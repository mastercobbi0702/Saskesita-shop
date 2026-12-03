/**
 * Fase 5 · llegada por producto y fila (spec preventas §3, §9; D6): reparto
 * estricto por orden de compra, llegada parcial, vista previa = reparto real,
 * movimiento `reabasto`, «revísalo primero», «Repartir» con 0 piezas y el botón
 * del detalle fuera de turno. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { avisosDe, conComprobante, consultaPg, reservasCuadran } from "../helpers/pedido-confiable";
import { codigoDe, datos } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, disponible, enFila, renglonDe, sumarStock } from "../helpers/fila";

type Reparto = { pedido_id: string; piezas: number; estado: string }[];
type Llegada = { reparto: Reparto; disponible: number; revisar_primero: string[] };

describe.skipIf(!credencialesPresentes())("Fase 5 · llegada por producto y fila", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const llegan = async (quien: UsuarioPrueba, varianteId: string, n: number) =>
    datos<Llegada>(await quien.sb.rpc("registrar_llegada_producto", { p_variante_id: varianteId, p_piezas_llegaron: n }));

  it("llega 1 pieza para un renglón de 2: se le guarda, sin «¡Llegó!», y la siguiente no se adelanta", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 2);
    const b = await enFila(jefa, p.varianteId, 1);

    const r = await llegan(aux, p.varianteId, 1);
    expect(r.reparto).toEqual([expect.objectContaining({ pedido_id: a.id, piezas: 1, estado: "guardadas" })]);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ piezas_apartadas: 1, llegada: false });
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ piezas_apartadas: 0, llegada: false });
    expect((await avisosDe(a.id)).map((x) => x.tipo)).not.toContain("preventa_llego");
    expect(await reservasCuadran([p.varianteId])).toEqual([]);

    const r2 = await llegan(aux, p.varianteId, 2);
    expect(r2.reparto.map((x) => [x.pedido_id, x.piezas, x.estado])).toEqual([
      [a.id, 1, "lista"],
      [b.id, 1, "lista"],
    ]);
    expect((await avisosDe(a.id)).map((x) => x.tipo)).toContain("preventa_llego");
    expect(r2.disponible).toBe(0);
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
  });

  it("reparte en orden de compra y deja las sobrantes como existencia", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await enFila(jefa, p.varianteId, 1);
    const r = await llegan(jefa, p.varianteId, 3);
    expect(r.reparto.map((x) => x.pedido_id)).toEqual([a.id, b.id]);
    expect(r.disponible).toBe(1);
    expect(await disponible(p.varianteId)).toBe(1);
  });

  it("la vista previa es el reparto real y no deja nada", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 2);
    const b = await enFila(jefa, p.varianteId, 1);
    await enFila(jefa, p.varianteId, 1);
    const antes = await consultaPg("select count(*)::int as n from public.avisos where pedido_id = any($1)", [[a.id, b.id]]);

    const previa = datos<Llegada & { vista_previa: boolean }>(
      await jefa.sb.rpc("vista_previa_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 3 }),
    );
    expect(previa.vista_previa).toBe(true);
    expect(await disponible(p.varianteId)).toBe(0);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ piezas_apartadas: 0, llegada: false });
    expect(await consultaPg("select count(*)::int as n from public.avisos where pedido_id = any($1)", [[a.id, b.id]])).toEqual(
      antes,
    );

    const real = await llegan(jefa, p.varianteId, 3);
    expect(real.reparto).toEqual(previa.reparto);
    expect(real.disponible).toBe(previa.disponible);
  });

  it("la llegada deja el movimiento con motivo reabasto", async () => {
    const p = await crearPreventaProducto();
    await enFila(jefa, p.varianteId, 1);
    await jefa.sb.rpc("registrar_llegada_producto", {
      p_variante_id: p.varianteId,
      p_piezas_llegaron: 4,
      p_nota: "caja 1 de 2",
    });
    const movs = await consultaPg<{ delta: number; motivo: string; nota: string }>(
      "select delta, motivo::text as motivo, nota from public.movimientos_inventario where variante_id = $1 and motivo = 'reabasto'",
      [p.varianteId],
    );
    expect(movs).toEqual([{ delta: 4, motivo: "reabasto", nota: "llegada de preventa · caja 1 de 2" }]);
  });

  it("«Repartir» con 0 piezas reparte lo disponible; un anticipo en revisión sale en «revísalo primero»", async () => {
    const p = await crearPreventaProducto();
    const enRevision = await apartar(p.varianteId, 1);
    await conComprobante(enRevision.pagoId);
    const a = await enFila(jefa, p.varianteId, 1);
    await sumarStock(p.varianteId, 1); // piezas sin repartir (p. ej., un reparto que no pudo esperar)

    const r = await llegan(jefa, p.varianteId, 0);
    expect(r.reparto.map((x) => x.pedido_id)).toEqual([a.id]);
    expect(r.revisar_primero).toEqual([enRevision.numero]);
    const movs = await consultaPg(
      "select 1 from public.movimientos_inventario where variante_id = $1 and motivo = 'reabasto'",
      [p.varianteId],
    );
    expect(movs).toEqual([]);
  });

  it("el botón del detalle fuera de turno da FUERA_DE_TURNO; en turno, aparta", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await enFila(jefa, p.varianteId, 1);
    await sumarStock(p.varianteId, 1);
    expect(codigoDe(await aux.sb.rpc("registrar_llegada", { p_pedido_id: b.id, p_item_ids: null }))).toBe("FUERA_DE_TURNO");
    datos(await aux.sb.rpc("registrar_llegada", { p_pedido_id: a.id, p_item_ids: null }));
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: true });
  });

  it("errores: rol, piezas fuera de rango y producto que no es preventa", async () => {
    const p = await crearPreventaProducto();
    expect(codigoDe(await almacen.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 }))).toBe(
      "ROL_INSUFICIENTE",
    );
    expect(codigoDe(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1000 }))).toBe(
      "PIEZAS_INVALIDAS",
    );
    await consultaPg(
      "update public.productos set es_preventa = false, anticipo_pct = null, anticipo_minimo_monto = null where id = $1",
      [p.productoId],
    );
    expect(codigoDe(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 }))).toBe(
      "NO_ES_PREVENTA",
    );
  });
});

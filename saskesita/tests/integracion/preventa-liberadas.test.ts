/**
 * Fase 5 · lo liberado pasa a la siguiente de la fila (spec preventas Anexo A
 * D6, L1, L2; §9 «una cancelación reasigna la pieza»), el anticipo verificado
 * tarde y «Saltar en la fila». Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, reservasCuadran } from "../helpers/pedido-confiable";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import { codigoDe, confirmado, datos, pagoSaldo, vencerSaldo, vencerUno } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, enFila, renglonDe, verificar } from "../helpers/fila";

describe.skipIf(!credencialesPresentes())("Fase 5 · liberadas y saltos", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const llegan = async (varianteId: string, n: number) =>
    datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: varianteId, p_piezas_llegaron: n }));

  it("un vencimiento sin liquidar pasa la pieza a la siguiente (L2)", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    const saldo = (await pagoSaldo(a.id))!.id as string;
    // Vencer y procesar en una transacción (confirmado): nadie más lo ve vencido a medias.
    expect(
      await confirmado(async (c) => {
        await vencerSaldo(saldo, 4, c);
        return vencerUno(a.id, saldo, c);
      }),
    ).toBe("vencido");
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
  });

  it("cancelar el pedido completo pasa la pieza a la siguiente (L1)", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: a.id, p_motivo: CAUSA_PRUEBA }));
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true });
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
  });

  it("las piezas guardadas de un renglón cancelado pasan a la siguiente", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 2);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1); // a: guardadas 1 de 2
    const ra = await renglonDe(a.id, p.varianteId);
    datos(
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: a.id,
        p_item_ids: [ra.id],
        p_causa: "proveedor",
        p_motivo: "El proveedor ya no la surte",
      }),
    );
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
  });

  it("un anticipo verificado tarde no recibe nada solo: espera a «Repartir» (supuesto 6)", async () => {
    const p = await crearPreventaProducto();
    const c = await apartar(p.varianteId, 1);
    const r = await llegan(p.varianteId, 1);
    expect(r).toMatchObject({ reparto: [], disponible: 1 });
    await verificar(jefa, c);
    expect(await renglonDe(c.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    // «Repartir» = la llegada con 0 piezas: le da la pieza que estaba disponible.
    const rep = await llegan(p.varianteId, 0);
    expect(rep).toMatchObject({ disponible: 0 });
    expect(await renglonDe(c.id, p.varianteId)).toMatchObject({ llegada: true, piezas_apartadas: 1 });
  });

  it("saltar: lo guardado pasa a la siguiente; la próxima llegada le devuelve su lugar", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 2);
    const b = await enFila(jefa, p.varianteId, 1);
    await llegan(p.varianteId, 1);
    const ra = await renglonDe(a.id, p.varianteId);

    expect(codigoDe(await aux.sb.rpc("saltar_en_fila", { p_item_id: ra.id, p_motivo: "No contesta" }))).toBe(
      "ROL_INSUFICIENTE",
    );
    expect(codigoDe(await jefa.sb.rpc("saltar_en_fila", { p_item_id: ra.id, p_motivo: "no" }))).toBe("MOTIVO_INVALIDO");
    const s = datos<{ piezas_liberadas: number }>(
      await jefa.sb.rpc("saltar_en_fila", { p_item_id: ra.id, p_motivo: "No contesta desde hace un mes" }),
    );
    expect(s.piezas_liberadas).toBe(1);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ saltado: true, piezas_apartadas: 0 });
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: true });
    const bit = await consultaPg<{ motivo: string }>(
      "select datos_despues->>'motivo' as motivo from public.auditoria_pedidos where registro_id = $1 and accion = 'SALTAR_EN_FILA'",
      [ra.id],
    );
    expect(bit).toEqual([{ motivo: "No contesta desde hace un mes" }]);

    await llegan(p.varianteId, 2);
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ saltado: false, llegada: true, piezas_apartadas: 2 });

    const rb = await renglonDe(b.id, p.varianteId);
    expect(codigoDe(await jefa.sb.rpc("saltar_en_fila", { p_item_id: rb.id, p_motivo: "Ya llegó, no aplica" }))).toBe(
      "NO_ESTA_EN_FILA",
    );
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
  });
});

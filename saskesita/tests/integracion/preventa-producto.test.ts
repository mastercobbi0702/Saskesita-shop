/**
 * Fase 5 · acciones por producto (spec preventas §4, §5, §9): cambiar la fecha
 * no mueve llegada_prometida, avisa a las abiertas y reabre el detector salvo a
 * quien eligió esperar; cancelar por el proveedor salta los pedidos con
 * comprobante en revisión, deja el producto inactivo, se puede volver a correr
 * y no reparte lo que libera. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { avisosDe, conComprobante, consultaPg } from "../helpers/pedido-confiable";
import { compensacionesDe, pedidoDe } from "../helpers/pedido-y-pago";
import { codigoDe, datos, fechaCentro } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, disponible, enFila, renglonDe } from "../helpers/fila";

describe.skipIf(!credencialesPresentes())("Fase 5 · fecha y proveedor", () => {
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

  it("cambiar la fecha: avisa a las abiertas, no mueve la promesa y reabre el detector salvo «Prefiero esperar»", async () => {
    const p = await crearPreventaProducto();
    const d = await enFila(jefa, p.varianteId, 1); // primera de la fila: le llega
    const a = await enFila(jefa, p.varianteId, 1); // tuvo oferta de retraso, ya terminada
    const b = await apartar(p.varianteId, 1); // sin anticipo verificado
    const c = await enFila(jefa, p.varianteId, 1); // eligió «Prefiero esperar»
    datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 }));
    await consultaPg("update public.pedido_items set retraso_ofrecido_en = now() where pedido_id = $1", [a.id]);
    await consultaPg(
      "update public.pedido_items set retraso_ofrecido_en = now(), espera_elegida_en = now() where pedido_id = $1",
      [c.id],
    );
    const [antes] = await consultaPg<{ prometida: string }>(
      "select llegada_prometida::text as prometida from public.pedido_items where pedido_id = $1",
      [a.id],
    );
    const nueva = fechaCentro(150);

    expect(codigoDe(await aux.sb.rpc("cambiar_fecha_estimada", { p_producto_id: p.productoId, p_fecha: nueva }))).toBe(
      "ROL_INSUFICIENTE",
    );
    expect(codigoDe(await jefa.sb.rpc("cambiar_fecha_estimada", { p_producto_id: p.productoId, p_fecha: fechaCentro(0) }))).toBe(
      "FECHA_INVALIDA",
    );
    const r = datos<{ avisadas: number; reabiertos: number }>(
      await jefa.sb.rpc("cambiar_fecha_estimada", { p_producto_id: p.productoId, p_fecha: nueva, p_nota: "El fabricante la movió" }),
    );
    expect(r).toMatchObject({ avisadas: 3, reabiertos: 1 });

    const [despues] = await consultaPg<{ prometida: string; ofrecido: boolean }>(
      "select llegada_prometida::text as prometida, retraso_ofrecido_en is not null as ofrecido from public.pedido_items where pedido_id = $1",
      [a.id],
    );
    expect(despues).toEqual({ prometida: antes.prometida, ofrecido: false });
    const [conEspera] = await consultaPg<{ ofrecido: boolean }>(
      "select retraso_ofrecido_en is not null as ofrecido from public.pedido_items where pedido_id = $1",
      [c.id],
    );
    expect(conEspera.ofrecido).toBe(true);
    const [prod] = await consultaPg<{ fecha: string }>(
      "select fecha_estimada_llegada::text as fecha from public.productos where id = $1",
      [p.productoId],
    );
    expect(prod.fecha).toBe(nueva);

    for (const x of [a, b, c]) {
      const av = (await avisosDe(x.id)).find((v) => v.tipo === "preventa_nueva_fecha");
      expect(av?.datos, x.numero).toMatchObject({ producto_id: p.productoId, fecha_estimada: nueva });
    }
    expect((await avisosDe(d.id)).map((v) => v.tipo)).not.toContain("preventa_nueva_fecha");

    const otra = datos(await jefa.sb.rpc("cambiar_fecha_estimada", { p_producto_id: p.productoId, p_fecha: nueva }));
    expect(otra).toMatchObject({ sin_cambio: true, avisadas: 0 });
  });

  it("cancelar por el proveedor: salta las de comprobante en revisión, deja el producto inactivo y se puede volver a correr", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await apartar(p.varianteId, 1);
    const compB = await conComprobante(b.pagoId);
    const c = await apartar(p.varianteId, 1);

    expect(codigoDe(await jefa.sb.rpc("cancelar_preventa_producto", { p_producto_id: p.productoId, p_nota: "no" }))).toBe(
      "MOTIVO_INVALIDO",
    );
    const r = datos<{ cancelados: number; revisar_primero: string[]; errores: unknown[] }>(
      await jefa.sb.rpc("cancelar_preventa_producto", {
        p_producto_id: p.productoId,
        p_nota: "El fabricante canceló la producción",
      }),
    );
    expect(r).toEqual({ ok: true, cancelados: 2, revisar_primero: [b.numero], errores: [] });

    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ cancelado: true });
    expect((await compensacionesDe(a.id)).map((k) => [k.causa, k.estado])).toEqual([["proveedor", "esperando_eleccion"]]);
    expect((await pedidoDe(c.id)).estado).toBe("cancelado");
    expect(await compensacionesDe(c.id)).toEqual([]);
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ cancelado: false });
    const [prod] = await consultaPg<{ estado: string; cancelada: boolean }>(
      "select estado::text as estado, preventa_cancelada_en is not null as cancelada from public.productos where id = $1",
      [p.productoId],
    );
    expect(prod).toEqual({ estado: "inactivo", cancelada: true });

    // La dueña revisa el comprobante de b y vuelve a correr la cancelación.
    const [g] = await consultaPg<{ monto: string }>("select monto from public.pagos where id = $1", [b.pagoId]);
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: b.pagoId,
        p_comprobante_ids: [compB],
        p_monto_recibido: Number(g.monto),
        p_referencia: `${MARCA}-f5-prov`,
      }),
    );
    const r2 = datos(
      await jefa.sb.rpc("cancelar_preventa_producto", { p_producto_id: p.productoId, p_nota: "Segunda vuelta" }),
    );
    expect(r2).toMatchObject({ cancelados: 1, revisar_primero: [] });
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ cancelado: true });
  });

  it("lo que libera la cancelación del proveedor no se reparte a las que cancela la misma corrida", async () => {
    const p = await crearPreventaProducto();
    const a = await enFila(jefa, p.varianteId, 2);
    const b = await enFila(jefa, p.varianteId, 1);
    datos(await jefa.sb.rpc("registrar_llegada_producto", { p_variante_id: p.varianteId, p_piezas_llegaron: 1 }));
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ piezas_apartadas: 1 });

    const r = datos(
      await jefa.sb.rpc("cancelar_preventa_producto", { p_producto_id: p.productoId, p_nota: "Ya no hay producción" }),
    );
    expect(r).toMatchObject({ cancelados: 2 });
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ cancelado: true, llegada: false });
    expect(await disponible(p.varianteId)).toBe(1);
  });
});

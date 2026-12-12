/**
 * 3e · L1: cancelar solo la preventa (decisión 3; A.2, COH-04).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import {
  codigoDe,
  compensacionesDe,
  datos,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  sql,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { atrasar, pagosDe } from "../helpers/preventas";

const HAY_DB = credencialesPresentes();
const DB = admin();

function cancelar(p: PedidoPrueba, u: UsuarioPrueba, ids: string[]) {
  return DB.rpc("cancelar_por_clienta", {
    p_numero: p.numero,
    p_token: null,
    p_auth_uid: u.userId,
    p_codigo: null,
    p_item_ids: ids,
  });
}

describe.skipIf(!HAY_DB)("Cancelar solo la preventa (0036 §E4)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("mixto: cancela la preventa, compensa solo su anticipo y lo de existencia pasa a pagado", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    const r = datos<{ ok: boolean; total: boolean; compensacion_id: string }>(
      await cancelar(p, u, [p.itemIds[1]]),
    );

    expect(r).toMatchObject({ ok: true, total: false });
    const [item] = await sql<{ cancelacion_causa: string; saldo_monto: string }>(
      "select cancelacion_causa, saldo_monto from public.pedido_items where id = $1",
      [p.itemIds[1]],
    );
    expect(item).toEqual({ cancelacion_causa: "revocacion", saldo_monto: "0.00" });
    const comps = await compensacionesDe(p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({ id: r.compensacion_id, causa: "revocacion", monto_de_pago: 500 });
    expect(comps[0].bono_pct ?? 0).toBe(0);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await i7Rotos()).toEqual([]);
  });

  it("decisión 7: con lo de existencia ya enviado, el pedido completo no se cancela; la preventa sí, y el envío extra que se prestó no se devuelve", async () => {
    const u = await crearUsuario();
    // Existencia 300 + preventa 1000 al 50 % + envío 200 = 1000 pagados (anticipo 500).
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    // Camino real de 3d (n.º 20): atrasada, la clienta pide el envío aparte, lo paga y Logística manda lo de existencia.
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string; monto: number }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    expect(cargo.monto).toBe(200);
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-3E" }),
    );

    const total = await DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    });
    expect(codigoDe(total)).toBe("SOLO_PREVENTA_CANCELABLE");

    expect(datos<{ ok: boolean; total: boolean }>(await cancelar(p, u, [p.itemIds[1]]))).toMatchObject({
      ok: true,
      total: false,
    });

    // n.º 20: se compensa el anticipo de la preventa y el envío ORIGINAL (no se prestó, lo de existencia
    // salió con el envío extra); el envío extra, que sí se prestó, no entra en ninguna compensación.
    const comps = await compensacionesDe(p.id);
    // Las dos nacen en la misma transacción (mismo creado_en): el orden no está definido.
    expect(comps.map((c) => c.causa).sort()).toEqual(["envio_no_prestado", "revocacion"]);
    const rev = comps.find((c) => c.causa === "revocacion")!;
    const env = comps.find((c) => c.causa === "envio_no_prestado")!;
    expect(rev).toMatchObject({ monto_de_pago: 500, pedido_item_ids: [p.itemIds[1]] });
    expect(env).toMatchObject({ monto_de_pago: 200, monto_de_saldo: 0, pago_id: null, pedido_item_ids: null });
    expect(rev.bono_pct ?? 0).toBe(0);
    expect(env.bono_pct ?? 0).toBe(0);
    expect((await pagosDe(p.id, "envio_extra"))[0]).toMatchObject({ estado: "aprobado" });
    const [b] = await sql<{ kp: string; bp: string }>(
      "select kp::text, bp::text from public._bolsa($1)",
      [p.id],
    );
    expect(Number(b.kp), "500 + 200 comprometidos").toBe(700);
    expect(Number(b.bp), "300 de existencia + 200 del envío extra").toBe(500);
    const [ped] = await sql<{ estado: string; guia_tracking: string; guia_existencia: string }>(
      "select estado, guia_tracking, guia_existencia from public.pedidos where id = $1",
      [p.id],
    );
    expect(ped.estado).toBe("enviado");
    expect(ped.guia_tracking).toBe(ped.guia_existencia);
    expect(await i7Rotos()).toEqual([]);
  });

  it("doble clic: devuelve el mismo resultado sin otra compensación", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 800, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await cancelar(p, u, [p.itemIds[1]]));
    const otra = datos<{ ok: boolean; ya_cancelado: boolean; total: boolean }>(
      await cancelar(p, u, [p.itemIds[1]]),
    );
    expect(otra).toMatchObject({ ok: true, ya_cancelado: true, total: false });
    expect(await compensacionesDe(p.id)).toHaveLength(1);
  });

  it("una oferta de retraso viva queda sin efecto y la revocación va sin bono", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const [{ id: oferta }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              500, 0, null, array[$2::uuid], 'propuesta') as id`,
      [p.id, p.itemIds[1]],
    );

    datos(await cancelar(p, u, [p.itemIds[1]]));

    const comps = await compensacionesDe(p.id);
    expect(comps.find((c) => c.id === oferta)!.estado).toBe("sin_efecto");
    const rev = comps.find((c) => c.causa === "revocacion")!;
    expect(rev.monto_de_pago).toBe(500);
    expect(rev.bono_pct ?? 0).toBe(0);
    expect(await i7Rotos()).toEqual([]);
  });

  it("una oferta de retraso compartida por dos renglones: queda sin efecto y el otro renglón vuelve al detector", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 600, preventa: true }, { precio: 400, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const [{ id: oferta }] = await sql<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'],
              500, 0, null, array[$2::uuid, $3::uuid], 'propuesta') as id`,
      [p.id, p.itemIds[0], p.itemIds[1]],
    );
    // Como la deja el detector: los dos renglones ya tienen la oferta.
    await sql("update public.pedido_items set retraso_ofrecido_en = now() where id = any ($1::uuid[])", [p.itemIds]);

    datos(await cancelar(p, u, [p.itemIds[0]]));

    const comps = await compensacionesDe(p.id);
    expect(comps.find((c) => c.id === oferta)!.estado).toBe("sin_efecto");
    const vivas = comps.filter((c) => c.estado !== "sin_efecto");
    expect(vivas.map((c) => c.causa)).toEqual(["revocacion"]);
    expect(vivas[0]).toMatchObject({ monto_de_pago: 300, pedido_item_ids: [p.itemIds[0]] });
    const items = await sql<{ id: string; retraso_ofrecido_en: string | null; cancelacion_causa: string | null }>(
      "select id, retraso_ofrecido_en, cancelacion_causa from public.pedido_items where id = any ($1::uuid[])",
      [p.itemIds],
    );
    expect(items.find((i) => i.id === p.itemIds[1])).toMatchObject({
      retraso_ofrecido_en: null,
      cancelacion_causa: null,
    });
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    expect(await i7Rotos()).toEqual([]);
  });

  it("dos preventas: cancelar una deja el pedido en preventa_anticipo", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 600, preventa: true }, { precio: 400, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);

    datos(await cancelar(p, u, [p.itemIds[0]]));

    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    expect((await compensacionesDe(p.id)).map((c) => c.monto_de_pago)).toEqual([300]);
  });

  it("si los renglones elegidos son todo lo que queda, cancela el pedido completo", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 1000, preventa: true }], { clienta: u });
    await pagar(jefa, p.pagoId);
    const pagado = (await sql<{ m: string }>("select monto as m from public.pagos where id = $1", [p.pagoId]))[0].m;

    const r = datos<{ ok: boolean; total: boolean }>(await cancelar(p, u, [p.itemIds[0]]));

    expect(r.total).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await compensacionesDe(p.id)).map((c) => c.monto_de_pago)).toEqual([Number(pagado)]);
    expect(await i7Rotos()).toEqual([]);
  });

  it("antes de verificar el anticipo no se cancela solo una parte", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u });
    const r = await cancelar(p, u, [p.itemIds[1]]);
    expect(r.error?.message ?? (r.data as { error?: string }).error).toBe("SOLO_PREVENTA_CANCELABLE");
  });
});

/**
 * 3b · Trigger 13: puntos_segun_estado_pedido de la 0036 (spec pedido confiable
 * §2.1 punto 13; §12 «Puntos»).
 *
 * Otorga al entrar a un estado pagado desde CUALQUIER estado (también desde
 * cancelado, en una reactivación), con el neto de puntos en 0 y sin pagos
 * pendientes con monto. Los renglones cancelados no suman. La reversión al
 * cancelar queda igual que en 0031.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { envejecerPedido, pedidoDe, pedir, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

async function puntosDe(clienteId: string): Promise<number> {
  const { data } = await DB.from("cuenta_puntos")
    .select("puntos")
    .eq("cliente_id", clienteId)
    .maybeSingle();
  return Number(data?.puntos ?? 0);
}

async function deltasDe(pedidoId: string): Promise<number[]> {
  const { data } = await DB.from("movimientos_puntos")
    .select("delta")
    .eq("pedido_id", pedidoId)
    .order("creado_en");
  return (data ?? []).map((m) => Number(m.delta));
}

describe.skipIf(!HAY_DB)("3b · trigger 13 de puntos (0036)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("un pedido reactivado desde cancelado otorga sus puntos una sola vez", async () => {
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 850, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      sb: clienta.sb,
      email: clienta.email,
    });
    await envejecerPedido(p.id, 49);
    for (let i = 0; i < 15 && (await pedidoDe(p.id)).estado !== "cancelado"; i++) {
      await DB.rpc("liberar_reservas_vencidas");
    }
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");

    // Pago tardío: el comprobante llega y la dueña aprueba (T16).
    await conComprobante(p.pagoId);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await puntosDe(clienta.clienteId!)).toBe(8);

    await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]);
    expect(await puntosDe(clienta.clienteId!), "avanzar no duplica").toBe(8);
    expect(await deltasDe(p.id)).toEqual([8]);
  }, 120_000);

  it("los renglones cancelados no suman puntos", async () => {
    const clienta = await crearUsuario();
    const a = await crearVariante({ precio: 500, stock: 5 });
    const b = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir(
      [
        { variante_id: a.varianteId, cantidad: 1 },
        { variante_id: b.varianteId, cantidad: 1 },
      ],
      { sb: clienta.sb, email: clienta.email },
    );
    // Simula un renglón que se cayó antes del pago (causa de 3a).
    await sql(
      `update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'proveedor'
        where pedido_id = $1 and variante_id = $2`,
      [p.id, b.varianteId],
    );

    await conComprobante(p.pagoId);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();

    expect(await puntosDe(clienta.clienteId!), "floor((800 − 300) / 100)").toBe(5);
  }, 120_000);

  it("una contra entrega de legado en logística sin cobrar no otorga; al cobrarse y entregarse, sí", async () => {
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 850, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      sb: clienta.sb,
      email: clienta.email,
      metodo: "contra_entrega",
      cp: "39300",
    });

    // Tipo #1005: el panel lo movió a logística sin registrar el cobro.
    await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]);
    await sql("update public.pedidos set estado = 'enviado' where id = $1", [p.id]);
    expect(await puntosDe(clienta.clienteId!), "sin pago no hay puntos").toBe(0);

    await sql("update public.pagos set estado = 'aprobado' where id = $1", [p.pagoId]);
    await sql("update public.pedidos set estado = 'entregado' where id = $1", [p.id]);
    expect(await puntosDe(clienta.clienteId!)).toBe(8);
    expect(await deltasDe(p.id)).toEqual([8]);
  }, 120_000);
});

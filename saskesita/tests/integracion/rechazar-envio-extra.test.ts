/**
 * 3i · Rechazar o cerrar sin aviso la ronda de un cargo de «envío extra» (3d n.º 21; 0036 §G).
 *
 * Si la preventa ya llegó (o el pedido ya no está en preventa_anticipo), pedir otro
 * comprobante de ese cargo es falso: el saldo toma su lugar y la clienta ya no puede
 * subirlo. El rechazo lo CIERRA («sistema»), sin plazo nuevo y sin avisar. Con la
 * preventa sin llegar, el rechazo sigue igual que en 3b.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { avisosDePedido, pedidoDe, revertido, rondaDe, type Fila } from "../helpers/pedido-y-pago";
import { atrasar, datos, pagoSaldo, pagosDe, preventaVerificada, type PedidoPreventa } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const HORA = 3_600_000;

describe.skipIf(!HAY_DB)("3i · rechazar_revision sobre el cargo de envío extra (0036 §G)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Mixto atrasado con el cargo de envío extra ya pedido y su comprobante en revisión. */
  async function cargoEnRevision(): Promise<{ p: PedidoPreventa; cargo: string }> {
    const p = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }]);
    await atrasar([p.itemIds[1]], 1);
    const r = datos<Fila>(
      await admin().rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    const cargo = r.pago_id as string;
    await conComprobante(cargo);
    return { p, cargo };
  }
  const rechazar = async (cargo: string) =>
    auxiliar.sb.rpc("rechazar_revision", {
      p_pago_id: cargo,
      p_comprobante_ids: await rondaDe(cargo),
      p_motivo: "No se alcanza a ver el monto",
    });

  it("con la preventa ya llegada: cierra el cargo (sistema), sin aviso, sin plazo nuevo y fuera de «Esperando pago»", async () => {
    const { p, cargo } = await cargoEnRevision();
    // La ronda abierta impide que la llegada cierre el cargo (_cerrar_envio_extra).
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    expect((await pagosDe(p.id, "envio_extra"))[0].cerrado_en, "la llegada no lo cerró").toBeNull();

    const r = datos<Fila>(await rechazar(cargo));

    expect(r).toMatchObject({ ok: true, cerrado: true });
    const [g] = await pagosDe(p.id, "envio_extra");
    expect(g).toMatchObject({ estado: "pendiente", cerrado_motivo: "sistema" });
    expect(g.cerrado_en).not.toBeNull();
    const { data: esperando } = await jefa.sb.from("v_pagos_esperando").select("pago_id").eq("pedido_id", p.id);
    expect((esperando ?? []).map((f) => f.pago_id)).not.toContain(cargo);
    expect((await avisosDePedido(p.id)).map((a) => a.tipo)).not.toContain("comprobante_rechazado");
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    // uq_pagos_envio_extra_pendiente quedó libre: cabe otro cargo vivo (se deshace).
    await revertido(async (c) => {
      await c.query(
        `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
         values ($1, 'transferencia_manual', 200, 'pendiente', 'envio_extra')`,
        [p.id],
      );
    });
    // La ronda quedó rechazada y la RPC es idempotente: repetirla no revive nada.
    expect(datos<Fila>(await rechazar(cargo))).toMatchObject({ ok: false, ya_revisado: true });
  });

  it("contra-prueba: con la preventa sin llegar sigue como en 3b (pendiente, 48 h más y con aviso)", async () => {
    const { p, cargo } = await cargoEnRevision();

    const r = datos<Fila>(await rechazar(cargo));

    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("cerrado");
    const [g] = await pagosDe(p.id, "envio_extra");
    expect(g.cerrado_en).toBeNull();
    expect(g.estado).toBe("pendiente");
    expect((Date.parse(String(g.vence_en)) - Date.now()) / HORA).toBeGreaterThan(47);
    expect((await avisosDePedido(p.id)).map((a) => a.tipo)).toContain("comprobante_rechazado");
  });

  it("cerrar sin aviso la ronda del cargo con la del saldo abierta NO baja el pedido de por_validar", async () => {
    const { p, cargo } = await cargoEnRevision();
    // La preventa llega con la ronda del cargo abierta; la clienta sube el comprobante del saldo.
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    await conComprobante(saldo);
    expect((await pedidoDe(p.id)).estado, "el saldo en revisión sostiene por_validar").toBe("por_validar");

    const r = datos<Fila>(
      await jefa.sb.rpc("cerrar_revision_sin_aviso", {
        p_pago_id: cargo,
        p_motivo: "no_corresponde",
        p_nota: "Cargo que ya no aplica",
      }),
    );

    expect(r).toMatchObject({ ok: true });
    // El cargo nunca movió el pedido a por_validar: cerrarlo no lo devuelve a pendiente_pago.
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    // Y el saldo se puede aprobar (si no, PEDIDO_ESTADO_NO_VALIDABLE).
    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: saldo, aprobar: true }));
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
  });

  it("cerrar sin aviso el cargo tras la llegada lo cierra (sistema) y sale de «Esperando pago»", async () => {
    const { p, cargo } = await cargoEnRevision();
    // La ronda abierta impide que la llegada cierre el cargo (_cerrar_envio_extra), y nada lo cierra después.
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));

    const r = datos<Fila>(
      await jefa.sb.rpc("cerrar_revision_sin_aviso", {
        p_pago_id: cargo,
        p_motivo: "no_corresponde",
        p_nota: "Cargo que ya no aplica",
      }),
    );

    expect(r).toMatchObject({ ok: true });
    const { data: esperando } = await jefa.sb.from("v_pagos_esperando").select("pago_id").eq("pedido_id", p.id);
    expect((esperando ?? []).map((f) => f.pago_id)).not.toContain(cargo);
    const [g] = await pagosDe(p.id, "envio_extra");
    expect(g).toMatchObject({ estado: "pendiente", cerrado_motivo: "sistema" });
    expect(g.cerrado_en).not.toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });
});

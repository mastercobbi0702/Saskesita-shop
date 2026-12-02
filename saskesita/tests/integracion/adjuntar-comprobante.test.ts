/**
 * 3b · Adjuntar un comprobante desde el panel (spec pedido confiable §3.6;
 * §10 caso 7; A.3 y A.5 «Transferencia hecha dentro del plazo»).
 *
 * Para un comprobante que llegó por WhatsApp o para «Lo vi en mi banco» (sin
 * archivo, con nota). Entra a la ronda como origen panel, guarda la fecha del
 * estado de cuenta y se permite en pedidos cancelados. En un pago cerrado pasa
 * por _revertir_pena_preventa (stub de 3b; lo redefine 3d).
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { comprobantesDe, pagoDe, pedidoDe, pedir, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
let n = 0;

describe.skipIf(!HAY_DB)("3b · adjuntar_comprobante_panel", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const adjuntar = (quien: UsuarioPrueba, pagoId: string, extra: Record<string, unknown> = {}) =>
    quien.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: pagoId,
      p_ruta: `pedidos/${MARCA}/panel-${n++}.png`,
      p_nota: null,
      p_sha256: null,
      p_fecha_transferencia: null,
      ...extra,
    });

  async function unPedido() {
    const v = await crearVariante({ precio: 300, stock: 5 });
    return pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
  }

  it("adjunta un comprobante de WhatsApp: entra a la ronda como del panel y el pedido pasa a revisión", async () => {
    const p = await unPedido();
    const sha = "cd".repeat(32);

    const r = await adjuntar(aux, p.pagoId, { p_sha256: sha, p_fecha_transferencia: HOY, p_nota: "Llegó por WhatsApp" });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, ronda: 1, pena: null });

    expect((await pedidoDe(p.id)).estado).toBe("por_validar");
    const [c] = await comprobantesDe(p.pagoId);
    expect(c).toMatchObject({
      id: (r.data as { comprobante_id: string }).comprobante_id,
      origen: "panel",
      subido_por: aux.userId,
      sha256: sha,
      estado_revision: "en_revision",
      nota: "Llegó por WhatsApp",
    });
    expect((await pagoDe(p.pagoId)).fecha_transferencia).toBe(HOY);
  }, 120_000);

  it("«Lo vi en mi banco» va sin archivo y exige una nota", async () => {
    const p = await unPedido();
    expect((await adjuntar(aux, p.pagoId, { p_ruta: null, p_nota: "ok" })).error?.message ?? "").toContain(
      "MOTIVO_INVALIDO",
    );

    const r = await adjuntar(aux, p.pagoId, { p_ruta: null, p_nota: "Lo vi en el estado de cuenta a las 10:40" });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await comprobantesDe(p.pagoId);
    expect(c.archivo_url).toBeNull();
    expect(c.origen).toBe("panel");
  }, 120_000);

  it("valida la ruta, el sha256 y la fecha", async () => {
    const p = await unPedido();
    expect((await adjuntar(aux, p.pagoId, { p_ruta: "../otro/archivo.png" })).error?.message ?? "").toContain(
      "RUTA_INVALIDA",
    );
    expect((await adjuntar(aux, p.pagoId, { p_sha256: "XYZ" })).error?.message ?? "").toContain("MOTIVO_INVALIDO");
    expect((await adjuntar(aux, p.pagoId, { p_fecha_transferencia: "2999-01-01" })).error?.message ?? "").toContain(
      "MOTIVO_INVALIDO",
    );
    expect(await comprobantesDe(p.pagoId)).toHaveLength(0);
  }, 120_000);

  it("es idempotente por ruta", async () => {
    const p = await unPedido();
    const ruta = `pedidos/${MARCA}/repetida-${n++}.png`;
    const a = await adjuntar(aux, p.pagoId, { p_ruta: ruta });
    const b = await adjuntar(aux, p.pagoId, { p_ruta: ruta });

    expect(b.error, b.error?.message).toBeNull();
    expect(b.data).toEqual({
      ok: true,
      ya_registrado: true,
      comprobante_id: (a.data as { comprobante_id: string }).comprobante_id,
    });
    expect(await comprobantesDe(p.pagoId)).toHaveLength(1);
  }, 120_000);

  it("se permite en un pedido cancelado: sale en «Pagos tardíos» como adjuntado por el panel", async () => {
    const p = await unPedido();
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: p.id, p_motivo: "Lo canceló la dueña" });

    const r = await adjuntar(aux, p.pagoId);
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const { data, error } = await aux.sb.from("v_pagos_tardios").select("adjunto_panel").eq("pago_id", p.pagoId);
    expect(error, error?.message).toBeNull();
    expect(data).toEqual([{ adjunto_panel: true }]);
  }, 120_000);

  it("en un pago cerrado pasa por _revertir_pena_preventa; con el stub de 3b sigue cerrado y se rechaza", async () => {
    const p = await unPedido();
    await sql("update public.pagos set cerrado_en = now(), cerrado_motivo = 'sistema' where id = $1", [p.pagoId]);
    const [stub] = await sql<{ nulo: boolean }>(
      "select public._revertir_pena_preventa($1::uuid, current_date) is null as nulo",
      [p.pagoId],
    );
    expect(stub.nulo).toBe(true);

    expect((await adjuntar(aux, p.pagoId)).error?.message ?? "").toContain("PAGO_NO_ACEPTA_COMPROBANTE");
  }, 120_000);

  it("almacén y las clientas no adjuntan; un pago ya aprobado no acepta más", async () => {
    const clienta = await crearUsuario();
    const p = await unPedido();
    expect((await adjuntar(almacen, p.pagoId)).error?.message ?? "").toContain("ROL_INSUFICIENTE");
    expect((await adjuntar(clienta, p.pagoId)).error?.message ?? "").toContain("ROL_INSUFICIENTE");

    await conComprobante(p.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true })).error).toBeNull();
    expect((await adjuntar(aux, p.pagoId)).error?.message ?? "").toContain("PAGO_NO_PENDIENTE");
  }, 120_000);
});

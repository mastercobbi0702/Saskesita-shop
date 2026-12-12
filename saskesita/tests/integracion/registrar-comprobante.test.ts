/**
 * Fase 3c · Registrar el comprobante subido (0036 §C).
 *
 * registrar_comprobante bloquea pago → pedido, repite las guardas, exige la ruta
 * pedidos/<pedido>/<pago>/<uuid>.<ext>, que el objeto exista con su MIME y ≤ 5 MB,
 * es idempotente por ruta y guarda origen, acceso y sesión. Se SALTA sin
 * Supabase local.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearUsuario } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  borrarSubidasDePrueba,
  consultaPg,
  pedidoConToken,
  rpcServidor,
  subirComprobanteDePrueba,
  tiposDeAviso,
  type PedidoConToken,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

interface Registro {
  ok: boolean;
  error?: string;
  comprobante_id?: string;
  ronda?: number;
  estado_pedido?: string;
  ya_registrado?: boolean;
}

const registrar = (
  p: PedidoConToken,
  ruta: string,
  sha256: string,
  extra: Partial<{ token: string | null; uid: string | null; modo: string; reemplaza: string | null }> = {},
) =>
  rpcServidor<Registro>("registrar_comprobante", {
    p_numero: p.numero,
    p_token: extra.token === undefined ? p.token : extra.token,
    p_auth_uid: extra.uid ?? null,
    p_ruta: ruta,
    p_sha256: sha256,
    p_modo: extra.modo ?? "agregar",
    p_reemplaza_id: extra.reemplaza ?? null,
  });

async function comprobante(id: string) {
  const { data, error } = await DB.from("comprobantes")
    .select("origen, acceso_id, subido_por, mime, tamano_bytes, sha256, estado_revision, ronda")
    .eq("id", id)
    .single();
  expect(error, error?.message).toBeNull();
  return data!;
}

describe.skipIf(!HAY_DB)("Registrar el comprobante (0036 §C)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);

  afterAll(async () => {
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 120_000);

  it("por enlace: queda en revisión con origen enlace y el acceso del checkout; el pedido pasa a por_validar", async () => {
    const p = await pedidoConToken();
    const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const r = await registrar(p, s.ruta, s.sha256);
    expect(r).toMatchObject({ ok: true, ronda: 1, estado_pedido: "por_validar", ya_registrado: false });
    expect(r).not.toHaveProperty("duplicado_de");

    const { data: acc } = await DB.from("pedido_accesos")
      .select("id")
      .eq("pedido_id", p.id)
      .eq("origen", "checkout")
      .single();
    expect(await comprobante(r.comprobante_id!)).toMatchObject({
      origen: "enlace",
      acceso_id: acc!.id,
      subido_por: null,
      mime: "image/png",
      tamano_bytes: s.tamano,
      sha256: s.sha256,
      estado_revision: "en_revision",
    });
    expect(await tiposDeAviso(p.id)).toContain("comprobante_recibido");
  }, 60_000);

  it("es idempotente por ruta: la segunda vez devuelve el mismo comprobante", async () => {
    const p = await pedidoConToken();
    const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId, mime: "application/pdf" });
    const r1 = await registrar(p, s.ruta, s.sha256);
    const r2 = await registrar(p, s.ruta, s.sha256);
    expect(r2).toMatchObject({ ok: true, comprobante_id: r1.comprobante_id, ya_registrado: true });
    const { count } = await DB.from("comprobantes")
      .select("id", { count: "exact", head: true })
      .eq("pago_id", p.pagoId);
    expect(count).toBe(1);
  }, 60_000);

  it("el mismo archivo (sha256) en otro pedido se registra y no devuelve duplicado_de (§10, caso 15)", async () => {
    const a = await pedidoConToken();
    const b = await pedidoConToken();
    const sa = await subirComprobanteDePrueba({ pedidoId: a.id, pagoId: a.pagoId });
    expect((await registrar(a, sa.ruta, sa.sha256)).ok).toBe(true);
    const sb = await subirComprobanteDePrueba({ pedidoId: b.id, pagoId: b.pagoId });
    const r = await registrar(b, sb.ruta, sa.sha256);
    expect(r).toMatchObject({ ok: true, ya_registrado: false });
    expect(r, "la señal de duplicado solo la ve el panel").not.toHaveProperty("duplicado_de");
    expect((await comprobante(r.comprobante_id!)).sha256).toBe(sa.sha256);
  }, 60_000);

  it("con sesión: origen cuenta y subido_por es la clienta", async () => {
    const u = await crearUsuario();
    const p = await pedidoConToken({ sb: u.sb });
    const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId, mime: "image/jpeg" });
    const r = await registrar(p, s.ruta, s.sha256, { token: null, uid: u.userId });
    expect(r.ok).toBe(true);
    expect(await comprobante(r.comprobante_id!)).toMatchObject({
      origen: "cuenta",
      subido_por: u.userId,
      mime: "image/jpeg",
    });
  }, 60_000);

  it("rutas ajenas, mal formadas o sin objeto se rechazan", async () => {
    const p = await pedidoConToken();
    const otro = await pedidoConToken();
    const ajena = await subirComprobanteDePrueba({ pedidoId: otro.id, pagoId: otro.pagoId });
    expect(await registrar(p, ajena.ruta, ajena.sha256)).toEqual({ ok: false, error: "RUTA_INVALIDA" });

    const rara = await subirComprobanteDePrueba({
      pedidoId: p.id,
      pagoId: p.pagoId,
      ruta: `pedidos/${p.id}/${p.pagoId}/no-es-uuid.png`,
    });
    expect(await registrar(p, rara.ruta, rara.sha256)).toEqual({ ok: false, error: "RUTA_INVALIDA" });

    const sinObjeto = `pedidos/${p.id}/${p.pagoId}/${randomUUID()}.png`;
    expect(await registrar(p, sinObjeto, "a".repeat(64))).toEqual({ ok: false, error: "ARCHIVO_INVALIDO" });
  }, 60_000);

  it("MIME que no coincide con la extensión, sha256 mal formado o modo raro se rechazan", async () => {
    const p = await pedidoConToken();
    const disfrazado = await subirComprobanteDePrueba({
      pedidoId: p.id,
      pagoId: p.pagoId,
      mime: "application/pdf",
      ruta: `pedidos/${p.id}/${p.pagoId}/${randomUUID()}.png`,
    });
    expect(await registrar(p, disfrazado.ruta, disfrazado.sha256)).toEqual({
      ok: false,
      error: "ARCHIVO_INVALIDO",
    });

    const bueno = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    expect(await registrar(p, bueno.ruta, "XYZ")).toEqual({ ok: false, error: "ARCHIVO_INVALIDO" });
    await expect(registrar(p, bueno.ruta, bueno.sha256, { modo: "otro" })).rejects.toThrow(/MODO_INVALIDO/);
    expect(
      await registrar(p, bueno.ruta, bueno.sha256, { token: "skp_inventado" }),
    ).toEqual({ ok: false, error: "SIN_ACCESO" });
  }, 60_000);

  it("reemplazar el propio lo deja sustituido y la ronda sigue en 3 como máximo", async () => {
    const p = await pedidoConToken();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
      ids.push((await registrar(p, s.ruta, s.sha256)).comprobante_id!);
    }
    const cuarto = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    expect(await registrar(p, cuarto.ruta, cuarto.sha256)).toEqual({ ok: false, error: "LIMITE_COMPROBANTES" });

    const r = await registrar(p, cuarto.ruta, cuarto.sha256, { modo: "reemplazar", reemplaza: ids[0] });
    expect(r.ok).toBe(true);
    expect((await comprobante(ids[0])).estado_revision).toBe("sustituido");
    const { count } = await DB.from("comprobantes")
      .select("id", { count: "exact", head: true })
      .eq("pago_id", p.pagoId)
      .eq("estado_revision", "en_revision");
    expect(count).toBe(3);
  }, 120_000);

  it("tardío: cancelado por plazo lo acepta, el pedido sigue cancelado y avisa como tardío", async () => {
    const p = await pedidoConToken();
    await DB.from("pagos")
      .update({ vence_en: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", p.pagoId);
    await consultaPg("select public.liberar_reservas_vencidas()");
    const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    expect(await registrar(p, s.ruta, s.sha256)).toMatchObject({ ok: true, estado_pedido: "cancelado" });
    const tipos = await tiposDeAviso(p.id);
    expect(tipos).toContain("comprobante_tardio_recibido");
    expect(tipos).not.toContain("comprobante_recibido");
  }, 60_000);
});

/**
 * Fase 3c · Autorizar una subida de comprobante (0036 §C).
 *
 * contexto_subida y autorizar_subida_comprobante: acceso, pago vigente, MIME y
 * tamaño, topes de la ronda, tope por pago (6 al día) y cuota global (400 al
 * día, 300 MB). Es el ÚNICO archivo que gasta la cuota global `subidas:global`:
 * la pone en cero al empezar y al terminar. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  borrarSubidasDePrueba,
  consultaPg,
  pedidoConToken,
  rpcServidor,
  subirComprobanteDePrueba,
  tokenDe,
  type PedidoConToken,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const DB = admin();
const PNG = { mime: "image/png", tamano: 2048 };

const autorizar = (
  p: PedidoConToken,
  extra: Partial<{ token: string | null; uid: string | null; mime: string; tamano: number; modo: string; reemplaza: string | null }> = {},
) =>
  rpcServidor<Record<string, unknown>>("autorizar_subida_comprobante", {
    p_numero: p.numero,
    p_token: extra.token === undefined ? p.token : extra.token,
    p_auth_uid: extra.uid ?? null,
    p_mime: extra.mime ?? PNG.mime,
    p_tamano: extra.tamano ?? PNG.tamano,
    p_modo: extra.modo ?? "agregar",
    p_reemplaza_id: extra.reemplaza ?? null,
  });

async function registrar(p: PedidoConToken, token = p.token) {
  const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
  const r = await rpcServidor<{ ok: boolean; comprobante_id: string }>("registrar_comprobante", {
    p_numero: p.numero,
    p_token: token,
    p_auth_uid: null,
    p_ruta: s.ruta,
    p_sha256: s.sha256,
    p_modo: "agregar",
    p_reemplaza_id: null,
  });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.comprobante_id;
}

const reiniciarCuotaGlobal = () =>
  consultaPg("delete from public.rate_limits where clave = 'subidas:global'");

describe.skipIf(!HAY_DB)("Autorizar la subida de un comprobante (0036 §C)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    await reiniciarCuotaGlobal();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await reiniciarCuotaGlobal();
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 120_000);

  it("contexto_subida da el prefijo pedidos/<pedido>/<pago>/ sin efectos", async () => {
    const p = await pedidoConToken();
    expect(
      await rpcServidor("contexto_subida", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    ).toEqual({ ok: true, pedido_id: p.id, pago_id: p.pagoId, prefijo: `pedidos/${p.id}/${p.pagoId}/` });
    expect(
      await rpcServidor("contexto_subida", { p_numero: p.numero, p_token: "skp_x", p_auth_uid: null }),
    ).toEqual({ ok: false, error: "SIN_ACCESO" });
  }, 60_000);

  it("autoriza un PNG por enlace y da el prefijo y la extensión", async () => {
    const p = await pedidoConToken();
    expect(await autorizar(p)).toEqual({
      ok: true,
      pedido_id: p.id,
      pago_id: p.pagoId,
      prefijo: `pedidos/${p.id}/${p.pagoId}/`,
      extension: "png",
    });
    expect(await autorizar(p, { mime: "application/pdf" })).toMatchObject({ ok: true, extension: "pdf" });
  }, 60_000);

  it("autoriza con la sesión de la dueña, sin token", async () => {
    const u = await crearUsuario();
    const p = await pedidoConToken({ sb: u.sb });
    expect(await autorizar(p, { token: null, uid: u.userId })).toMatchObject({ ok: true });
  }, 60_000);

  it("MIME o tamaño inválidos → ARCHIVO_INVALIDO; sin acceso → SIN_ACCESO; modo raro → MODO_INVALIDO", async () => {
    const p = await pedidoConToken();
    const err = (e: string) => ({ ok: false, error: e });
    expect(await autorizar(p, { mime: "image/heic" })).toEqual(err("ARCHIVO_INVALIDO"));
    expect(await autorizar(p, { tamano: 0 })).toEqual(err("ARCHIVO_INVALIDO"));
    expect(await autorizar(p, { tamano: 5_242_881 })).toEqual(err("ARCHIVO_INVALIDO"));
    expect(await autorizar(p, { token: "skp_inventado" })).toEqual(err("SIN_ACCESO"));
    await expect(autorizar(p, { modo: "borrar" })).rejects.toThrow(/MODO_INVALIDO/);
  }, 60_000);

  it("contra entrega no acepta comprobante", async () => {
    const p = await pedidoConToken({ metodo: "contra_entrega" });
    expect(await autorizar(p)).toEqual({ ok: false, error: "PAGO_NO_ACEPTA_COMPROBANTE" });
  }, 60_000);

  it("cancelado por plazo acepta un tardío; cancelado desde el panel → PEDIDO_CERRADO", async () => {
    const porPlazo = await pedidoConToken();
    // Con el reloj de la base (B7): el del contenedor a veces va más de un minuto atrás del de la
    // Mac, y con `Date.now() - 60_000` el plazo aún no vencía para la base y no se cancelaba.
    await consultaPg("update public.pagos set vence_en = now() - interval '1 minute' where id = $1", [
      porPlazo.pagoId,
    ]);
    await consultaPg("select public.liberar_reservas_vencidas()");
    const { data: ped } = await DB.from("pedidos")
      .select("estado, cancelado_origen")
      .eq("id", porPlazo.id)
      .single();
    expect(ped).toEqual({ estado: "cancelado", cancelado_origen: "plazo" });
    expect(await autorizar(porPlazo)).toMatchObject({ ok: true });

    const porPanel = await pedidoConToken();
    const c = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: porPanel.id,
      p_motivo: CAUSA_PRUEBA,
    });
    expect(c.error, c.error?.message).toBeNull();
    expect(await autorizar(porPanel)).toEqual({ ok: false, error: "PEDIDO_CERRADO" });
  }, 60_000);

  it("con 3 comprobantes en revisión ya no deja agregar, pero sí reemplazar el propio", async () => {
    const p = await pedidoConToken();
    const propio = await registrar(p);
    await registrar(p);
    await registrar(p);
    expect(await autorizar(p)).toEqual({ ok: false, error: "LIMITE_COMPROBANTES" });
    expect(await autorizar(p, { modo: "reemplazar", reemplaza: propio })).toMatchObject({ ok: true });
  }, 60_000);

  it("no deja reemplazar un comprobante que subió otro enlace", async () => {
    const p = await pedidoConToken();
    const ajeno = await registrar(p);
    const otroToken = await tokenDe(p.id);
    expect(await autorizar(p, { token: otroToken, modo: "reemplazar", reemplaza: ajeno })).toEqual({
      ok: false,
      error: "REEMPLAZO_AJENO",
    });
  }, 60_000);

  it("tres rondas rechazadas cierran la subida; un rechazo por monto incompleto no cuenta", async () => {
    const p = await pedidoConToken();
    const rechazar = async (tipo: "otro" | "monto_incompleto") => {
      const cid = await registrar(p);
      const r = await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: [cid],
        p_motivo: "La imagen no se lee bien",
        p_tipo: tipo,
        p_faltante: tipo === "monto_incompleto" ? 100 : null,
      });
      expect(r.error, r.error?.message).toBeNull();
    };
    await rechazar("monto_incompleto");
    await rechazar("otro");
    await rechazar("otro");
    expect(await autorizar(p)).toMatchObject({ ok: true });
    await rechazar("otro");
    expect(await autorizar(p)).toEqual({ ok: false, error: "LIMITE_COMPROBANTES" });
  }, 120_000);

  it("6 autorizaciones al día por pago; la 7.ª → DEMASIADOS_INTENTOS", async () => {
    const p = await pedidoConToken();
    for (let i = 0; i < 6; i++) expect(await autorizar(p)).toMatchObject({ ok: true });
    expect(await autorizar(p)).toEqual({ ok: false, error: "DEMASIADOS_INTENTOS" });
  }, 60_000);

  it("con la cuota global del día agotada → CUOTA_DIARIA", async () => {
    const p = await pedidoConToken();
    await consultaPg(
      `insert into public.rate_limits (clave, ventana_inicio, conteo)
       values ('subidas:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 400)
       on conflict (clave, ventana_inicio) do update set conteo = 400`,
    );
    try {
      expect(await autorizar(p)).toEqual({ ok: false, error: "CUOTA_DIARIA" });
    } finally {
      await reiniciarCuotaGlobal();
    }
  }, 60_000);

  it("los archivos suben con los metadatos que lee registrar_comprobante", async () => {
    const p = await pedidoConToken();
    const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const filas = await consultaPg<{ mime: string; tamano: string }>(
      "select metadata->>'mimetype' as mime, metadata->>'size' as tamano from storage.objects where bucket_id = 'comprobantes' and name = $1",
      [s.ruta],
    );
    expect(filas).toEqual([{ mime: "image/png", tamano: String(s.tamano) }]);
  }, 60_000);
});

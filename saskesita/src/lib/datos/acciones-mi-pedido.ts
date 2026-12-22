"use server";

/**
 * Server Actions de «Mi pedido» (fase 3g; spec §3.5, §3.8, §4, §5 y A.2).
 *
 * Todas llaman a la BD con SERVICE ROLE: las RPC de «Mi pedido» no son
 * ejecutables por anon ni authenticated (3c). El acceso lo da el token de la
 * cookie `sk_token` (ruta del pedido) o el uid de la sesión, que la BD revisa
 * con `_acceso_pedido`. Cada acción empieza con `exigirMismoOrigen()`; las que
 * pueden abusarse llevan un límite por IP que falla cerrado. Los errores de
 * negocio vuelven como `{ ok: false, error }` con el mensaje de
 * `mensajeDeError`; nada de esto lanza, salvo un origen ajeno.
 */
import { createHash, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { updateTag } from "next/cache";
import { after } from "next/server";
import {
  fijarAvisoEnlaceNuevo,
  fijarCookieAcceso,
  leerTokenPedido,
  leerTokenViejo,
  olvidarCookie,
  olvidarTokenViejo,
} from "@/lib/acceso/cookie";
import {
  EXTENSION_POR_MIME,
  MIME_POR_EXTENSION,
  TAMANO_MAXIMO,
  esMimeComprobante,
  firmaCoincide,
} from "@/lib/archivos/firma-archivo";
import { obtenerUsuario } from "@/lib/auth/session";
import { procesarAvisos } from "@/lib/avisos/procesar";
import { correoCodigo, type PropositoCodigo } from "@/lib/correo/codigo-acceso";
import { enviarCorreo } from "@/lib/correo/resend";
import { codigoDe, mensajeDeError } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { limitePorIp } from "@/lib/seguridad/rate-limit";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { normalizarCorreo } from "@/lib/validacion";

export type Resultado<T extends object = object> =
  | ({ ok: true } & T)
  | { ok: false; error: string };

type Datos = Record<string, unknown>;
type Llamada = { ok: true; d: Datos } | { ok: false; error: string };

const DEMASIADOS = { ok: false as const, error: mensajeDeError("DEMASIADOS_INTENTOS") };

/** Cliente sin tipos de la BD: las RPC se nombran por texto. */
function admin(): SupabaseClient | null {
  return crearClienteAdmin() as unknown as SupabaseClient | null;
}

/** Lo que identifica a quien pide: token de la cookie de ese pedido y uid de la sesión. */
async function acceso(numero: string) {
  const [token, usuario] = await Promise.all([leerTokenPedido(numero), obtenerUsuario()]);
  return { p_numero: numero, p_token: token, p_auth_uid: usuario?.id ?? null };
}

/** Llama una RPC de servidor y normaliza su error a un mensaje para la clienta. */
async function llamar(fn: string, args: Datos): Promise<Llamada> {
  const sb = admin();
  if (!sb) {
    capturarError("mi_pedido.sin_service_role", new Error("falta SUPABASE_SERVICE_ROLE_KEY"), { fn });
    return { ok: false, error: mensajeDeError(null) };
  }
  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    const codigo = codigoDe(error.message);
    if (!codigo) capturarError(`mi_pedido.${fn}`, error, {});
    return { ok: false, error: mensajeDeError(codigo) };
  }
  const d = (data ?? {}) as Datos;
  if (d.ok === false || (d.enviar === false && typeof d.error === "string")) {
    return { ok: false, error: mensajeDeError(String(d.error ?? "")) };
  }
  return { ok: true, d };
}

/** Manda los avisos encolados después de responder (spec §3.8, after.md). */
function avisar(pedidoId?: string): void {
  after(() =>
    procesarAvisos(pedidoId ? { pedidoId } : { limite: 10 })
      .then(() => undefined)
      .catch((e) => capturarError("mi_pedido.avisos", e, {})),
  );
}

// ─── Subida del comprobante (spec §5) ────────────────────────────────────────

export async function prepararSubidaAction(
  numero: string,
  mime: string,
  tamano: number,
  modo: "agregar" | "reemplazar",
  reemplazaId: string | null = null,
): Promise<Resultado<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("subir", 10, 600))) return DEMASIADOS;
  if (!esMimeComprobante(mime) || !(tamano > 0 && tamano <= TAMANO_MAXIMO)) {
    return { ok: false, error: mensajeDeError("ARCHIVO_INVALIDO") };
  }
  const r = await llamar("autorizar_subida_comprobante", {
    ...(await acceso(numero)),
    p_mime: mime,
    p_tamano: Math.floor(tamano),
    p_modo: modo,
    p_reemplaza_id: reemplazaId,
  });
  if (!r.ok) return r;
  const extension = String(r.d.extension ?? EXTENSION_POR_MIME[mime]);
  const ruta = `${String(r.d.prefijo)}${randomUUID()}.${extension}`;
  const { data, error } = await admin()!
    .storage.from("comprobantes")
    .createSignedUploadUrl(ruta, { upsert: false });
  if (error || !data) {
    capturarError("mi_pedido.firma_subida", error ?? new Error("sin datos"), {});
    return { ok: false, error: mensajeDeError(null) };
  }
  return { ok: true, ruta, token: data.token };
}

export async function confirmarSubidaAction(
  numero: string,
  ruta: string,
  modo: "agregar" | "reemplazar",
  reemplazaId: string | null = null,
): Promise<Resultado> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("confirmar", 10, 600))) return DEMASIADOS;
  const quien = await acceso(numero);

  // Primero el contexto: la ruta debe ser de ESTE pedido y ESTE pago.
  const ctx = await llamar("contexto_subida", quien);
  if (!ctx.ok) return ctx;
  const prefijo = String(ctx.d.prefijo);
  const nombre = ruta.startsWith(prefijo) ? ruta.slice(prefijo.length) : "";
  const m = /^[0-9a-f-]{36}\.(png|jpg|webp|pdf)$/.exec(nombre);
  if (!m) return { ok: false, error: mensajeDeError("RUTA_INVALIDA") };

  const bucket = admin()!.storage.from("comprobantes");
  const { data: blob, error } = await bucket.download(ruta);
  if (error || !blob) return { ok: false, error: mensajeDeError("ARCHIVO_INVALIDO") };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = MIME_POR_EXTENSION[m[1]];
  const tipoGuardado = blob.type.split(";")[0].trim();
  if (
    bytes.length === 0 ||
    bytes.length > TAMANO_MAXIMO ||
    (tipoGuardado && tipoGuardado !== mime) ||
    !firmaCoincide(bytes, mime)
  ) {
    // Solo ese objeto, y solo porque la ruta ya se validó dentro del prefijo.
    await bucket.remove([ruta]);
    return { ok: false, error: mensajeDeError("ARCHIVO_INVALIDO") };
  }

  const r = await llamar("registrar_comprobante", {
    ...quien,
    p_ruta: ruta,
    p_sha256: createHash("sha256").update(bytes).digest("hex"),
    p_modo: modo,
    p_reemplaza_id: reemplazaId,
  });
  if (!r.ok) return r;
  avisar(String(ctx.d.pedido_id));
  return { ok: true };
}

// ─── Códigos y enlace (spec §3.5 y §4) ──────────────────────────────────────

/** Manda el código que generó la BD y le avisa si salió o no. */
async function mandarCodigo(d: Datos, proposito: PropositoCodigo, numero: string): Promise<void> {
  if (d.enviar !== true || typeof d.para !== "string" || typeof d.codigo !== "string") return;
  const { asunto, html, texto } = correoCodigo({
    proposito,
    numero,
    codigo: d.codigo,
    monto: d.monto == null ? null : Number(d.monto),
    clabeUltimos4: typeof d.clabe_ultimos4 === "string" ? d.clabe_ultimos4 : null,
  });
  const r = await enviarCorreo({
    para: d.para,
    asunto,
    html,
    texto,
    llaveIdempotencia: `codigo-${String(d.codigo_id)}`,
  });
  await llamar("marcar_envio_codigo", { p_codigo_id: d.codigo_id, p_ok: r.ok });
}

const MISMA_RESPUESTA = "Si los datos coinciden, te enviamos un código a tu correo.";

/** Recuperación: la respuesta nunca dice si el pedido o el correo existen. */
export async function solicitarCodigoAction(
  numero: string,
  email: string,
): Promise<Resultado<{ mensaje: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("codigo", 5, 900))) return DEMASIADOS;
  const n = (numero ?? "").trim();
  const correo = normalizarCorreo(email ?? "");
  if (n && correo) {
    after(async () => {
      try {
        const r = await llamar("solicitar_codigo", { p_numero: n, p_email: correo });
        if (r.ok) await mandarCodigo(r.d, "recuperar_enlace", n);
      } catch (e) {
        capturarError("mi_pedido.solicitar_codigo", e, {});
      }
    });
  }
  return { ok: true, mensaje: MISMA_RESPUESTA };
}

export async function canjearCodigoAction(
  numero: string,
  codigo: string,
): Promise<Resultado<{ numero: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("canje", 10, 900))) return DEMASIADOS;
  const invalido = { ok: false as const, error: mensajeDeError("CODIGO_INVALIDO") };
  if (!/^\d{6}$/.test((codigo ?? "").trim())) return invalido;
  const r = await llamar("canjear_codigo", { p_numero: (numero ?? "").trim(), p_codigo: codigo.trim() });
  if (!r.ok || typeof r.d.token !== "string") return invalido;
  const n = String(r.d.numero);
  await fijarCookieAcceso(n, r.d.token, String(r.d.expira_en));
  avisar();
  return { ok: true, numero: n };
}

/** «¿Compartiste este enlace? Genera uno nuevo»: revoca todos y manda uno al correo. */
export async function rotarEnlaceAction(numero: string): Promise<Resultado> {
  await exigirMismoOrigen();
  const r = await llamar("rotar_accesos", await acceso(numero));
  if (!r.ok) return r;
  await olvidarCookie(numero);
  // B7-ter T2 ([14]): el «Listo» de /pedido/recuperar sale con este aviso de un solo uso, no con la URL.
  await fijarAvisoEnlaceNuevo(numero);
  avisar();
  return { ok: true };
}

/** «Cerrar en este dispositivo»: revoca este token en la BD y borra la cookie. */
export async function olvidarDispositivoAction(numero: string): Promise<Resultado> {
  await exigirMismoOrigen();
  const token = await leerTokenPedido(numero);
  if (token) {
    const r = await llamar("revocar_acceso", { p_token: token });
    if (!r.ok) return r;
  }
  await olvidarCookie(numero);
  return { ok: true };
}

/** «Envíame un enlace nuevo»: solo con la cookie corta del enlace vencido. */
export async function reenviarEnlaceVencidoAction(): Promise<Resultado<{ correo: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("reenviar", 5, 3600))) return DEMASIADOS;
  const token = await leerTokenViejo();
  if (!token) return { ok: false, error: mensajeDeError("SIN_ACCESO") };
  const r = await llamar("reenviar_enlace_vencido", { p_token: token });
  if (!r.ok) return r;
  await olvidarTokenViejo();
  avisar();
  return { ok: true, correo: String(r.d.correo_enmascarado ?? "") };
}

// ─── Compensación (§9.6) ─────────────────────────────────────────────────────

/** Código para confirmar una elección; en reembolso queda atado a la CLABE. */
export async function pedirCodigoConfirmacionAction(
  numero: string,
  compensacionId: string,
  opcion: string,
  clabe: string | null,
): Promise<Resultado<{ monto: number; clabeUltimos4: string | null }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("codigo", 5, 900))) return DEMASIADOS;
  const r = await llamar("solicitar_codigo_confirmacion", {
    ...(await acceso(numero)),
    p_compensacion_id: compensacionId,
    p_opcion: opcion,
    p_clabe: clabe?.replace(/[\s-]/g, "") || null,
  });
  if (!r.ok) return r;
  after(() =>
    mandarCodigo(r.d, "confirmar_compensacion", numero).catch((e) =>
      capturarError("mi_pedido.codigo_confirmacion", e, {}),
    ),
  );
  return {
    ok: true,
    monto: Number(r.d.monto ?? 0),
    clabeUltimos4: typeof r.d.clabe_ultimos4 === "string" ? r.d.clabe_ultimos4 : null,
  };
}

export async function elegirCompensacionAction(
  numero: string,
  compensacionId: string,
  opcion: string,
  codigo: string | null,
  clabe: string | null,
  titular: string | null,
  banco: string | null,
): Promise<Resultado<{ estado: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("canje", 10, 900))) return DEMASIADOS;
  const r = await llamar("elegir_compensacion", {
    ...(await acceso(numero)),
    p_compensacion_id: compensacionId,
    p_opcion: opcion,
    p_codigo: codigo?.trim() || null,
    p_clabe: clabe?.replace(/[\s-]/g, "") || null,
    p_titular: titular?.trim() || null,
    p_banco: banco?.trim() || null,
  });
  if (!r.ok) return r;
  avisar();
  return { ok: true, estado: String(r.d.estado ?? "") };
}

/** Saldo a favor que quedó esperando cuenta: sesión + código al correo del pedido. */
export async function reclamarCreditoAction(
  compensacionId: string,
  codigo: string,
): Promise<Resultado<{ monto: number }>> {
  await exigirMismoOrigen();
  const usuario = await obtenerUsuario();
  if (!usuario) return { ok: false, error: mensajeDeError("SIN_ACCESO") };
  if (!(await limitePorIp("canje", 10, 900))) return DEMASIADOS;
  const r = await llamar("reclamar_credito_pendiente", {
    p_auth_uid: usuario.id,
    p_compensacion_id: compensacionId,
    p_codigo: (codigo ?? "").trim(),
  });
  if (!r.ok) return r;
  avisar();
  return { ok: true, monto: Number(r.d.monto ?? 0) };
}

// ─── Cancelar mi compra, devolver y «Ya lo recibí» (A.2) ─────────────────────

/** El código va al correo del pedido; la hora del aviso es la de esta solicitud (COH-11). */
export async function solicitarCodigoCancelacionAction(numero: string): Promise<Resultado> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("codigo", 5, 900))) return DEMASIADOS;
  const r = await llamar("solicitar_codigo_cancelacion", await acceso(numero));
  if (!r.ok) return r;
  after(() =>
    mandarCodigo(r.d, "cancelar_compra", numero).catch((e) =>
      capturarError("mi_pedido.codigo_cancelacion", e, {}),
    ),
  );
  return { ok: true };
}

/**
 * Todo el pedido (`itemIds` null) o solo los renglones de preventa indicados.
 * `total` es la bandera de la RPC (¿quedó cancelado el pedido completo?), no un monto.
 */
export async function cancelarCompraAction(
  numero: string,
  codigo: string | null,
  itemIds: string[] | null,
): Promise<Resultado<{ total: boolean }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("canje", 10, 900))) return DEMASIADOS;
  const r = await llamar("cancelar_por_clienta", {
    ...(await acceso(numero)),
    p_codigo: codigo?.trim() || null,
    p_item_ids: itemIds?.length ? itemIds : null,
  });
  if (!r.ok) return r;
  // B2 T13 (CAT-10/2): las piezas vuelven al inventario; el catálogo las ofrece ya.
  updateTag("productos");
  avisar();
  return { ok: true, total: r.d.total === true };
}

/**
 * «Quiero devolverlo» del pedido completo (después del envío, `itemIds` vacío) o «Quiero
 * devolverlas» de las piezas de existencia de un mixto atrasado (B4 T10, C/H8): las que trae
 * `devolver_existencia.item_ids`. La BD decide qué piezas valen.
 */
export async function solicitarDevolucionAction(
  numero: string,
  codigo: string | null,
  itemIds: string[] | null = null,
): Promise<Resultado<{ enviarAntesDe: string | null }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("canje", 10, 900))) return DEMASIADOS;
  const r = await llamar("solicitar_devolucion", {
    ...(await acceso(numero)),
    p_codigo: codigo?.trim() || null,
    p_item_ids: itemIds?.length ? itemIds : null,
  });
  if (!r.ok) return r;
  avisar();
  return {
    ok: true,
    enviarAntesDe: typeof r.d.enviar_antes_de === "string" ? r.d.enviar_antes_de : null,
  };
}

/**
 * «Ya lo recibí»: fija la entrega y abre la ventana de 5 días hábiles. En un mixto atrasado con lo
 * de existencia ya enviado es «Ya las recibí» (B4 T10): fija `existencia_entregada_en` y el pedido
 * sigue esperando la preventa.
 */
export async function confirmarRecibidoAction(
  numero: string,
): Promise<Resultado<{ devolverHasta: string | null }>> {
  await exigirMismoOrigen();
  const r = await llamar("confirmar_recibido", await acceso(numero));
  if (!r.ok) return r;
  avisar();
  return {
    ok: true,
    devolverHasta: typeof r.d.devolver_hasta === "string" ? r.d.devolver_hasta : null,
  };
}

// ─── Mixto con la preventa atrasada (A.1.1) ─────────────────────────────────

/** «Enviarme ya lo de existencia»: crea el cargo del envío extra (idempotente). */
export async function pedirEnvioExistenciaAction(numero: string): Promise<Resultado> {
  await exigirMismoOrigen();
  const r = await llamar("pedir_envio_existencia", await acceso(numero));
  if (!r.ok) return r;
  avisar();
  return { ok: true };
}

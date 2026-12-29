"use server";

/**
 * Acciones del chat de la clienta (diseño 7.4 y 10; contrato 5.8).
 *
 * Con el service role, como acciones-mi-pedido.ts: las seis funciones de la clienta son de servidor
 * (`_solo_servidor`). El acceso es el token de la cookie `sk_token` de ese pedido (el enlace) o el uid de la
 * sesión (la cuenta); la base lo revisa. Cada acción empieza con `exigirMismoOrigen()`. Los errores vuelven con
 * su código aparte (`ResultadoChat`) para que la vista decida qué pintar. Sin caché ni avisos (G16): los
 * avisos los manda la bandeja a los 15 minutos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { TAMANO_MAXIMO, esMimeFotoChat } from "@/lib/archivos/firma-archivo";
import { obtenerUsuario } from "@/lib/auth/session";
import { revisarFotoSubida } from "@/lib/chat/fotos-servidor";
import { MAX_FOTOS_MENSAJE, RUTA_FOTO, UUID, normalizarTextoChat } from "@/lib/chat/reglas";
import type { PaginaClienta, ResultadoChat } from "@/lib/chat/tipos";
import { codigoDe, mensajeDeError } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { limitePorIp } from "@/lib/seguridad/rate-limit";
import { crearClienteAdmin } from "@/lib/supabase/admin";

type Fallo = { ok: false; codigo: string; error: string };
type Acceso = { p_numero: string | null; p_token: string | null; p_auth_uid: string | null };
type Datos = Record<string, unknown>;
type Respuesta = { data: unknown; error: { message: string } | null };

const fallo = (codigo: string): Fallo => ({ ok: false, codigo, error: mensajeDeError(codigo) });

function desconocido(accion: string, e: unknown): Fallo {
  capturarError(`chat.${accion}`, e, {});
  return { ok: false, codigo: "ERROR_DESCONOCIDO", error: mensajeDeError(null) };
}

/** Cliente sin tipos de la BD: las RPC se nombran por texto, literal en cada llamada (G25). */
function admin(): SupabaseClient | null {
  return crearClienteAdmin() as unknown as SupabaseClient | null;
}

/** Regla 4: el token de la cookie de ese pedido y el uid de la sesión. Sin número ni sesión, nulo. */
async function acceso(e: string | null): Promise<Acceso | null> {
  // Un número que no es texto (una llamada armada a mano) vale nulo: no llega crudo a la cookie ni a la base.
  const numero = typeof e === "string" ? e : null;
  const [token, usuario] = await Promise.all([numero ? leerTokenPedido(numero) : null, obtenerUsuario()]);
  if (!numero && !usuario) return null;
  return { p_numero: numero, p_token: token, p_auth_uid: usuario?.id ?? null };
}

/** Regla 6: lo que regresa una RPC de la clienta. */
function resolver(accion: string, { data, error }: Respuesta): { ok: true; d: Datos } | Fallo {
  if (error) {
    const codigo = codigoDe(error.message);
    return codigo ? fallo(codigo) : desconocido(accion, error);
  }
  const d = (data ?? {}) as Datos;
  if (d.ok === true) return { ok: true, d };
  if (d.ok === false && typeof d.error === "string" && d.error !== "") return fallo(d.error);
  return desconocido(accion, new Error("respuesta sin ok"));
}

/** Un entero seguro mayor o igual a `minimo`, o nulo. */
function entero(n: unknown, minimo: number): number | null {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= minimo ? n : null;
}

function paginaDe(d: Datos): PaginaClienta {
  return {
    conversacion: (d.conversacion ?? null) as PaginaClienta["conversacion"],
    mensajes: (d.mensajes ?? []) as PaginaClienta["mensajes"],
    hay_anteriores: d.hay_anteriores === true,
  };
}

const SIN_SERVICE_ROLE = new Error("falta SUPABASE_SERVICE_ROLE_KEY");

export async function leerMensajesAction(e: {
  numero: string | null;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoChat<{ pagina: PaginaClienta }>> {
  await exigirMismoOrigen();
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("leerMensajesAction", SIN_SERVICE_ROLE);
  const desde = entero(e.desdeId, 1);
  const antes = entero(e.antesId, 1);
  const r = resolver(
    "leerMensajesAction",
    await sb.rpc("mensajes_clienta", {
      ...quien,
      ...(desde !== null ? { p_desde_id: desde } : {}),
      ...(antes !== null ? { p_antes_id: antes } : {}),
    }),
  );
  if (!r.ok) return r;
  return { ok: true, pagina: paginaDe(r.d) };
}

export async function enviarMensajeAction(e: {
  numero: string | null;
  pedido: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoChat<{ mensajeId: number }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("chat", 40, 600))) return fallo("CHAT_ESPERA");
  const fotos: unknown[] = Array.isArray(e.fotos) ? e.fotos : [];
  if (fotos.length > MAX_FOTOS_MENSAJE) return fallo("CHAT_FOTOS_MAXIMO");
  if (!fotos.every((f) => typeof f === "string" && UUID.test(f))) return fallo("CHAT_FOTO_VENCIDA");
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("enviarMensajeAction", SIN_SERVICE_ROLE);
  const r = resolver(
    "enviarMensajeAction",
    await sb.rpc("enviar_mensaje_clienta", {
      ...quien,
      p_pedido_numero: typeof e.pedido === "string" ? e.pedido : null,
      p_texto: normalizarTextoChat(typeof e.texto === "string" ? e.texto : ""),
      p_fotos: fotos,
      p_visto_hasta: entero(e.vistoHasta, 0) ?? 0,
    }),
  );
  if (!r.ok) return r;
  return { ok: true, mensajeId: Number(r.d.mensaje_id) };
}

export async function prepararFotoAction(e: {
  numero: string | null;
  mime: string;
  tamano: number;
}): Promise<ResultadoChat<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!(await limitePorIp("chat_foto", 30, 600))) return fallo("DEMASIADOS_INTENTOS");
  const tamano = entero(e.tamano, 1);
  if (typeof e.mime !== "string" || !esMimeFotoChat(e.mime) || tamano === null || tamano > TAMANO_MAXIMO) {
    return fallo("CHAT_FOTO_INVALIDA");
  }
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("prepararFotoAction", SIN_SERVICE_ROLE);
  const r = resolver(
    "prepararFotoAction",
    await sb.rpc("autorizar_foto_clienta", { ...quien, p_mime: e.mime, p_tamano: tamano }),
  );
  if (!r.ok) return r;
  const ruta = String(r.d.ruta ?? "");
  const { data, error } = await sb.storage.from("mensajes").createSignedUploadUrl(ruta, { upsert: false });
  if (error || !data) return desconocido("foto.firma", error ?? new Error("sin datos"));
  return { ok: true, ruta, token: data.token };
}

export async function confirmarFotoAction(e: {
  numero: string | null;
  ruta: string;
}): Promise<ResultadoChat<{ fotoId: string }>> {
  await exigirMismoOrigen();
  // Contador propio: cada vuelta baja hasta 5 MB del depósito antes de que la base revise el acceso.
  if (!(await limitePorIp("chat_confirmar", 30, 600))) return fallo("DEMASIADOS_INTENTOS");
  if (typeof e.ruta !== "string" || !RUTA_FOTO.test(e.ruta)) return fallo("CHAT_FOTO_VENCIDA");
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("confirmarFotoAction", SIN_SERVICE_ROLE);
  const revisada = await revisarFotoSubida(sb, e.ruta);
  if (!revisada.ok) return fallo("CHAT_FOTO_INVALIDA");
  const r = resolver(
    "confirmarFotoAction",
    await sb.rpc("registrar_foto_clienta", { ...quien, p_ruta: e.ruta, p_sha256: revisada.sha256 }),
  );
  if (!r.ok) return r;
  return { ok: true, fotoId: String(r.d.foto_id) };
}

export async function marcarLeidaAction(e: {
  numero: string | null;
  hastaId: number;
}): Promise<ResultadoChat> {
  await exigirMismoOrigen();
  const quien = await acceso(e.numero);
  if (!quien) return fallo("SIN_ACCESO");
  const sb = admin();
  if (!sb) return desconocido("marcarLeidaAction", SIN_SERVICE_ROLE);
  const r = resolver(
    "marcarLeidaAction",
    await sb.rpc("marcar_leida_clienta", { ...quien, p_hasta_id: entero(e.hastaId, 0) ?? 0 }),
  );
  if (!r.ok) return r;
  // Con el `T` por omisión (`object`), `{ ok: true }` se asigna sin conversión (Notas, 1).
  return { ok: true };
}

"use server";

import type { SupabaseClient } from "@supabase/supabase-js";
import { esMimeFotoChat, TAMANO_MAXIMO } from "@/lib/archivos/firma-archivo";
import { revisarFotoSubida } from "@/lib/chat/fotos-servidor";
import { MAX_FOTOS_MENSAJE, normalizarTextoChat, RUTA_FOTO, UUID } from "@/lib/chat/reglas";
import type { ConversacionPanel, MensajeConstancia } from "@/lib/chat/tipos";
import { capturarError } from "@/lib/observabilidad";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { esPersonal, fallo, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions del chat en el panel (diseño 7.4 y 8; contrato 5.8). Van con la sesión del personal: cada
 * función de la base revisa el rol y la tienda apagada. Aquí solo se revisa la forma de los argumentos antes de
 * llamar a la base (D37). Sin trabajo diferido ni invalidación de caché (G16; la prueba de fuente busca esos
 * nombres, por eso no se escriben aquí): el chat lee cada 10 s y la bandeja de avisos manda los correos a los
 * 15 minutos. Ninguna redirige (D17): «Escribirle a la clienta»
 * navega con `window.location.assign` y «Marcar como resuelta» recarga con `useAccionPanel` (G23).
 */

// Estas RPC aceptan null en el parámetro; el tipo generado no lo refleja (como acciones-compensaciones.ts).
const NULO = null as unknown as string;

const esUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
/** Un entero seguro mayor o igual a 0; si no, 0 (las marcas de lo visto y lo leído). */
const marca = (n: unknown): number => (typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0);
/** Un entero seguro mayor que 0; si no, nada (las páginas, D15). */
const idDePagina = (n: unknown): number | undefined =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0 ? n : undefined;

/** Hasta 3 fotos, cada una con forma de uuid: las reglas de la clienta (5.8, regla 3). */
function revisarFotos(fotos: unknown): { ok: true; fotos: string[] } | ReturnType<typeof fallo> {
  const lista: unknown[] = Array.isArray(fotos) ? fotos : [];
  if (lista.length > MAX_FOTOS_MENSAJE) return fallo("CHAT_FOTOS_MAXIMO");
  if (!lista.every(esUuid)) return fallo("CHAT_FOTO_VENCIDA");
  return { ok: true, fotos: lista as string[] };
}

export async function leerConversacionPanelAction(e: {
  id: string;
  desdeId?: number;
  antesId?: number;
}): Promise<ResultadoPanel<ConversacionPanel>> {
  await exigirMismoOrigen();
  if (!esUuid(e.id)) return fallo("CHAT_NO_EXISTE");
  const desde = idDePagina(e.desdeId);
  const antes = idDePagina(e.antesId);
  const supabase = await createClient();
  return resolverRpc<ConversacionPanel>(
    await supabase.rpc("conversacion_panel", {
      p_id: e.id,
      ...(desde !== undefined ? { p_desde_id: desde } : {}),
      ...(antes !== undefined ? { p_antes_id: antes } : {}),
    }),
  );
}

export async function enviarMensajePanelAction(e: {
  conversacionId: string;
  pedidoId: string | null;
  texto: string;
  fotos: string[];
  vistoHasta: number;
}): Promise<ResultadoPanel<{ mensajeId: number }>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  if (e.pedidoId != null && !esUuid(e.pedidoId)) return fallo("PEDIDO_INEXISTENTE");
  const fotos = revisarFotos(e.fotos);
  if (!fotos.ok) return fotos;
  const supabase = await createClient();
  const r = resolverRpc<number>(
    await supabase.rpc("enviar_mensaje_panel", {
      p_conversacion_id: e.conversacionId,
      p_pedido_id: e.pedidoId ?? NULO,
      // Postgres no guarda \u0000 y la RPC fallaría (diseño 7.4). El vacío lo decide la base.
      p_texto: normalizarTextoChat(typeof e.texto === "string" ? e.texto : ""),
      p_fotos: fotos.fotos,
      p_visto_hasta: marca(e.vistoHasta),
    }),
  );
  return r.ok ? { ok: true, datos: { mensajeId: Number(r.datos) } } : r;
}

export async function abrirConversacionAction(e: {
  clienteId: string | null;
  pedidoId: string | null;
}): Promise<ResultadoPanel<{ id: string }>> {
  await exigirMismoOrigen();
  if (e.clienteId == null && e.pedidoId == null) return fallo("CHAT_NO_EXISTE");
  if ((e.clienteId != null && !esUuid(e.clienteId)) || (e.pedidoId != null && !esUuid(e.pedidoId))) {
    return fallo("PEDIDO_INEXISTENTE");
  }
  const supabase = await createClient();
  const r = resolverRpc<string>(
    await supabase.rpc("abrir_conversacion_panel", {
      p_cliente_id: e.clienteId ?? NULO,
      p_pedido_id: e.pedidoId ?? NULO,
    }),
  );
  return r.ok ? { ok: true, datos: { id: String(r.datos) } } : r;
}

export async function marcarLeidaPanelAction(e: {
  conversacionId: string;
  hastaId: number;
}): Promise<ResultadoPanel<null>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("marcar_leida_panel", {
      p_conversacion_id: e.conversacionId,
      p_hasta_id: marca(e.hastaId),
    }),
  );
  return r.ok ? { ok: true, datos: null } : r;
}

export async function resolverConversacionAction(conversacionId: string): Promise<ResultadoPanel<null>> {
  await exigirMismoOrigen();
  if (!esUuid(conversacionId)) return fallo("CHAT_NO_EXISTE");
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("resolver_conversacion_panel", { p_conversacion_id: conversacionId }),
  );
  return r.ok ? { ok: true, datos: null } : r;
}

/**
 * Paso 1 de una foto del personal (diseño 8): `autorizar_foto_panel` con la sesión deja la foto autorizada y da
 * su ruta; con ella, el service role firma la subida al depósito `mensajes` (sin políticas de insert). El rol se
 * revisa antes de crear el cliente de service role, como prepararComprobanteReembolsoAction.
 */
export async function prepararFotoPanelAction(e: {
  conversacionId: string;
  mime: string;
  tamano: number;
}): Promise<ResultadoPanel<{ ruta: string; token: string }>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  const tamano =
    typeof e.tamano === "number" && Number.isSafeInteger(e.tamano) && e.tamano >= 1 && e.tamano <= TAMANO_MAXIMO
      ? e.tamano
      : null;
  if (typeof e.mime !== "string" || !esMimeFotoChat(e.mime) || tamano === null) return fallo("CHAT_FOTO_INVALIDA");
  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) {
    capturarError("chat.panel.foto.servicio", new Error("falta SUPABASE_SERVICE_ROLE_KEY"), {
      conversacionId: e.conversacionId,
    });
    return fallo("ERROR_DESCONOCIDO");
  }
  const r = resolverRpc<string>(
    await supabase.rpc("autorizar_foto_panel", {
      p_conversacion_id: e.conversacionId,
      p_mime: e.mime,
      p_tamano: tamano,
    }),
  );
  if (!r.ok) return r;
  const ruta = String(r.datos);
  const { data, error } = await servicio.storage.from("mensajes").createSignedUploadUrl(ruta, { upsert: false });
  if (error || !data) {
    capturarError("chat.panel.foto.firma", error ?? new Error("sin URL firmada"), {
      conversacionId: e.conversacionId,
    });
    return fallo("ERROR_DESCONOCIDO");
  }
  return { ok: true, datos: { ruta, token: data.token } };
}

/**
 * Paso 3 (diseño 8): el service role baja el archivo y revisa tamaño, tipo y firma de los bytes
 * (`revisarFotoSubida`, que borra el que no pasa); si pasa, `registrar_foto_panel` con la sesión la confirma.
 */
export async function confirmarFotoPanelAction(e: {
  conversacionId: string;
  ruta: string;
}): Promise<ResultadoPanel<{ fotoId: string }>> {
  await exigirMismoOrigen();
  if (!esUuid(e.conversacionId)) return fallo("CHAT_NO_EXISTE");
  if (
    typeof e.ruta !== "string" ||
    !RUTA_FOTO.test(e.ruta) ||
    !e.ruta.startsWith(`${e.conversacionId.toLowerCase()}/`)
  ) {
    return fallo("CHAT_FOTO_VENCIDA");
  }
  const supabase = await createClient();
  if (!(await esPersonal(supabase))) return fallo("ROL_INSUFICIENTE");
  const servicio = crearClienteAdmin();
  if (!servicio) {
    capturarError("chat.panel.foto.servicio", new Error("falta SUPABASE_SERVICE_ROLE_KEY"), {
      conversacionId: e.conversacionId,
    });
    return fallo("ERROR_DESCONOCIDO");
  }
  const revisada = await revisarFotoSubida(servicio as unknown as SupabaseClient, e.ruta);
  if (!revisada.ok) return fallo("CHAT_FOTO_INVALIDA");
  const r = resolverRpc<string>(
    await supabase.rpc("registrar_foto_panel", {
      p_conversacion_id: e.conversacionId,
      p_ruta: e.ruta,
      p_sha256: revisada.sha256,
    }),
  );
  return r.ok ? { ok: true, datos: { fotoId: String(r.datos) } } : r;
}

/**
 * «Elegir su mensaje» de «Me escribió a tiempo» (diseño 17.4 y 17.6): la misma lista del detalle del pedido, a
 * pedido. Con la sesión: la base revisa el rol (`ROL_INSUFICIENTE`). Sin la 0054 llega el error de la base y el
 * formulario lo muestra; teclear la hora sigue igual.
 */
export async function mensajesParaConstanciaAction(
  pedidoId: string,
): Promise<ResultadoPanel<{ mensajes: MensajeConstancia[] }>> {
  await exigirMismoOrigen();
  if (!esUuid(pedidoId)) return fallo("PEDIDO_INEXISTENTE");
  const supabase = await createClient();
  const r = resolverRpc<MensajeConstancia[] | null>(
    await supabase.rpc("mensajes_para_constancia_panel", { p_pedido_id: pedidoId, p_limite: 20 }),
  );
  if (!r.ok) return r;
  return { ok: true, datos: { mensajes: Array.isArray(r.datos) ? r.datos : [] } };
}

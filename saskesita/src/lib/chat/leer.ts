import "server-only";

/**
 * Lecturas del chat en el servidor (contrato 5.8). P3·T3 crea `leerChatClienta`; P4·T2 y P6·T6 agregan
 * las del panel al final.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { obtenerUsuario } from "@/lib/auth/session";
import type {
  Bandeja,
  ChatDeMiPedido,
  ConversacionPanel,
  FiltroBandeja,
  MensajeConstancia,
  MensajesDePedido,
  PaginaClienta,
} from "@/lib/chat/tipos";
import { UUID } from "@/lib/chat/reglas";
import { codigoDe } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

/**
 * Los 50 mensajes más nuevos de la clienta, con el service role y el acceso de la cookie de ese pedido o
 * de la sesión. `CHAT_EN_TU_CUENTA` da `{ enCuenta: true }`; cualquier otro error, `null` (y Sentry si no
 * es de negocio). Sin número y sin sesión, `null` sin llamar a la base.
 */
export async function leerChatClienta(numero: string | null): Promise<ChatDeMiPedido | null> {
  const [token, usuario] = await Promise.all([numero ? leerTokenPedido(numero) : null, obtenerUsuario()]);
  if (!numero && !usuario) return null;
  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (!sb) {
    capturarError("chat.leer", new Error("falta SUPABASE_SERVICE_ROLE_KEY"), {});
    return null;
  }
  const { data, error } = await sb.rpc("mensajes_clienta", {
    p_numero: numero,
    p_token: token,
    p_auth_uid: usuario?.id ?? null,
  });
  if (error) {
    if (!codigoDe(error.message)) capturarError("chat.leer", error, {});
    return null;
  }
  const d = (data ?? {}) as Record<string, unknown>;
  if (d.ok === true) {
    return {
      conversacion: (d.conversacion ?? null) as PaginaClienta["conversacion"],
      mensajes: (d.mensajes ?? []) as PaginaClienta["mensajes"],
      hay_anteriores: d.hay_anteriores === true,
    };
  }
  if (d.error === "CHAT_EN_TU_CUENTA") return { enCuenta: true };
  if (typeof d.error !== "string" || !codigoDe(d.error)) {
    capturarError("chat.leer", new Error(`mensajes_clienta: ${String(d.error)}`), {});
  }
  return null;
}

/**
 * La bandeja del panel (diseño 5.3), con la sesión. `pagina` empieza en 1. Sin búsqueda no se manda `p_q`
 * (vale nulo en la base). Un error da `null` y va a Sentry.
 */
export async function leerBandeja(filtro: FiltroBandeja, q: string | null, pagina: number): Promise<Bandeja | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("bandeja_mensajes_panel", {
    p_filtro: filtro,
    p_pagina: pagina,
    ...(q ? { p_q: q } : {}),
  });
  if (error) {
    capturarError("chat.panel.bandeja_mensajes_panel", error, {});
    return null;
  }
  const d = (data ?? {}) as Partial<Bandeja>;
  return { total: Number(d.total ?? 0), filas: Array.isArray(d.filas) ? d.filas : [] };
}

/**
 * La conversación para el primer render de /panel/mensajes/[id] (diseño 5.4), con la sesión. Solo `p_id`: los
 * 50 más nuevos. No marca leído (eso lo hace `Conversacion` ya a la vista). Un id sin forma de uuid y
 * `CHAT_NO_EXISTE` dan `null` sin Sentry; cualquier otro error, `null` con Sentry.
 */
export async function leerConversacionPanel(id: string): Promise<ConversacionPanel | null> {
  if (!UUID.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("conversacion_panel", { p_id: id });
  if (error) {
    if (codigoDe(error.message) !== "CHAT_NO_EXISTE") capturarError("chat.panel.conversacion_panel", error, {});
    return null;
  }
  return (data ?? null) as ConversacionPanel | null;
}

/** «Mensajes de este pedido» (diseño 5.5): los 5 más recientes. Un error da `null` y va a Sentry. */
export async function mensajesDePedidoPanel(pedidoId: string): Promise<MensajesDePedido | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mensajes_de_pedido_panel", { p_pedido_id: pedidoId, p_limite: 5 });
  if (error) {
    capturarError("chat.panel.mensajes_de_pedido_panel", error, {});
    return null;
  }
  const d = (data ?? {}) as Partial<MensajesDePedido>;
  return { conversacion_id: d.conversacion_id ?? null, mensajes: Array.isArray(d.mensajes) ? d.mensajes : [] };
}

/**
 * «¿Cuál mensaje?» (diseño 17.6): los mensajes de la clienta que sirven de constancia para este pedido, del más
 * nuevo al más viejo, con la sesión (la base revisa el rol). Un error, también sin la 0054, da `[]` y va a Sentry:
 * la opción del mensaje no sale y lo demás sigue como hoy (16.3).
 */
export async function mensajesParaConstancia(pedidoId: string): Promise<MensajeConstancia[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("mensajes_para_constancia_panel", {
    p_pedido_id: pedidoId,
    p_limite: 20,
  });
  if (error) {
    capturarError("chat.panel.mensajes_para_constancia_panel", error, {});
    return [];
  }
  return Array.isArray(data) ? (data as unknown as MensajeConstancia[]) : [];
}

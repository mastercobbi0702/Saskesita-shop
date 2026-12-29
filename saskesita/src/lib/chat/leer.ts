import "server-only";

/**
 * Lecturas del chat en el servidor (contrato 5.8). P3·T3 crea `leerChatClienta`; P4·T2 y P6·T6 agregan
 * las del panel al final.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { obtenerUsuario } from "@/lib/auth/session";
import type { ChatDeMiPedido, PaginaClienta } from "@/lib/chat/tipos";
import { codigoDe } from "@/lib/errores/codigos";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";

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

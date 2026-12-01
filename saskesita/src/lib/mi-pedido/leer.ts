import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { leerTokenPedido } from "@/lib/acceso/cookie";
import { obtenerUsuario } from "@/lib/auth/session";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import type { MiPedido } from "./tipos";

/**
 * Lee «Mi pedido» con service role (spec §3.4): `mi_pedido` no es ejecutable
 * por anon ni authenticated. Pasa el token de la cookie de ESTE pedido y el uid
 * de la sesión; la BD decide. Con `soloSesion` (la cuenta) no usa el token.
 */
export async function leerMiPedido(
  numero: string,
  opciones: { soloSesion?: boolean } = {},
): Promise<{ mi: MiPedido | null; haySesion: boolean }> {
  const [token, usuario] = await Promise.all([
    opciones.soloSesion ? Promise.resolve(null) : leerTokenPedido(numero),
    obtenerUsuario(),
  ]);
  const haySesion = Boolean(usuario);
  const sb = crearClienteAdmin() as unknown as SupabaseClient | null;
  if (!sb || (!token && !usuario)) return { mi: null, haySesion };
  const { data, error } = await sb.rpc("mi_pedido", {
    p_numero: numero,
    p_token: token,
    p_auth_uid: usuario?.id ?? null,
  });
  if (error) {
    capturarError("mi_pedido.leer", error, {});
    return { mi: null, haySesion };
  }
  return { mi: (data as MiPedido | null) ?? null, haySesion };
}

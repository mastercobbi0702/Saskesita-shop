import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";
import { rutaInternaSegura } from "@/lib/auth/rutas";
import type { Database } from "@/types/supabase";

/**
 * A dónde va alguien recién autenticada, por ROL: el personal activo a
 * `/panel` y cualquier otro caso (clienta, error, RPC ausente) a `/cuenta`.
 *
 * Usa la RPC `soy_personal()` (0045 §2), que no mira el nivel aal. Así una
 * integrante del personal con 2FA que entra en aal1 va a `/panel`, donde el
 * proxy le pide el código; antes se leía `usuarios_admin` con RLS `es_admin()`,
 * que en aal1 con factor da falso y la mandaba a `/cuenta` (F2/9).
 * Debe llamarse SOLO con la sesión ya creada.
 */
export async function destinoTrasEntrar(
  supabase: SupabaseClient<Database>,
): Promise<"/panel" | "/cuenta"> {
  try {
    const { data, error } = await supabase.rpc("soy_personal");
    return !error && data === true ? "/panel" : "/cuenta";
  } catch {
    return "/cuenta";
  }
}

/**
 * Destino final del callback de Auth, ya con la sesión creada:
 *  - `type === "recovery"`: SIEMPRE `/restablecer`, ignorando `next`, para que
 *    un enlace de recuperación no deje una sesión activa en otra ruta.
 *  - `next` interno y seguro: se respeta.
 *  - Sin `next`, o con uno que saldría de la tienda web: por rol.
 */
export async function resolverDestino(
  supabase: SupabaseClient<Database>,
  type: EmailOtpType | null,
  nextCrudo: string | null,
): Promise<string> {
  if (type === "recovery") return "/restablecer";
  const seguro = nextCrudo ? rutaInternaSegura(nextCrudo, "") : "";
  return seguro || destinoTrasEntrar(supabase);
}

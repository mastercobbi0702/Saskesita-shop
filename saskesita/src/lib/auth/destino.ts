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

/**
 * Destino al entrar con correo y contraseña, ya con la verificación en dos
 * pasos en cuenta (B1 T4): si el destino es del panel y la sesión recién
 * creada es aal1 con un factor verificado, primero va a `/verificar-2fa`, con
 * el destino en `redirect`.
 *
 * El proxy ya pide el código en `/panel`, pero si la Server Action redirige a
 * `/panel`, Next pide esa ruta por dentro, sigue la redirección del proxy y
 * deja la dirección en `/panel` con la pantalla del código. Si no se puede
 * leer el nivel, se deja el destino: el proxy sigue pidiendo el código.
 * `jwt` es el `access_token` de la sesión nueva.
 */
export async function destinoConSegundoPaso(
  supabase: SupabaseClient<Database>,
  destino: string,
  jwt: string | undefined,
): Promise<string> {
  if (!destino.startsWith("/panel")) return destino;
  try {
    const { data, error } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel(jwt);
    if (!error && data?.currentLevel === "aal1" && data.nextLevel === "aal2") {
      return `/verificar-2fa?redirect=${encodeURIComponent(destino)}`;
    }
  } catch {
    /* el proxy pide el código de todos modos */
  }
  return destino;
}

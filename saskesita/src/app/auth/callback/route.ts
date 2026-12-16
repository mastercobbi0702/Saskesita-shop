import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { resolverDestino } from "@/lib/auth/destino";

/**
 * Route Handler del callback de OAuth y de confirmación por correo.
 *
 * Soporta dos formatos según cómo regrese Supabase:
 *  - `code` (flujo PKCE de OAuth / magic link) → `exchangeCodeForSession`.
 *  - `token_hash` + `type` (confirmación de correo / recuperación) → `verifyOtp`.
 *
 * Resolución del destino tras autenticar:
 *  - `type === "recovery"`: se FUERZA `/restablecer` ignorando cualquier `next`.
 *    Evita que un enlace de recuperación termine en otra ruta con sesión activa
 *    sin haber cambiado la contraseña.
 *  - Si vino un `next` explícito y seguro (cliente lo pasó): se respeta.
 *  - Si NO vino `next`, o vino uno que saldría de la tienda web: se resuelve por
 *    ROL con `soy_personal()` (personal → `/panel`, clienta → `/cuenta`), como
 *    hace `iniciarSesion`. Ver `src/lib/auth/destino.ts`.
 *
 * Las cookies de sesión las escribe `@supabase/ssr` vía el cookieStore.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // `next` CRUDO: solo si el cliente lo envió. Lo sanea `resolverDestino`; si no
  // vino o no es seguro, decide por rol.
  const nextCrudo = searchParams.get("next");

  const supabase = await createClient();

  // Confirmación de correo / recuperación (token_hash + type).
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      const destino = await resolverDestino(supabase, type, nextCrudo);
      return NextResponse.redirect(`${origin}${destino}`);
    }
  }

  // OAuth / magic link (code).
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      // En el flujo `code` no hay `type` de email; nunca es recovery por esta vía.
      const destino = await resolverDestino(supabase, type, nextCrudo);
      return NextResponse.redirect(`${origin}${destino}`);
    }
  }

  // Si no hay parámetros válidos o el canje falla, volvemos al login con aviso.
  return NextResponse.redirect(`${origin}/login?error=auth`);
}

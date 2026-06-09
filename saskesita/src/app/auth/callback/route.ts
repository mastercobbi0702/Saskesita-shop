import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { rutaInternaSegura } from "@/lib/auth/rutas";

/**
 * Route Handler del callback de OAuth y de confirmación por correo.
 *
 * Soporta dos formatos según cómo regrese Supabase:
 *  - `code` (flujo PKCE de OAuth / magic link) → `exchangeCodeForSession`.
 *  - `token_hash` + `type` (confirmación de correo de registro) → `verifyOtp`.
 * Tras validar, redirige al destino interno seguro (`next`). Las cookies de
 * sesión las escribe `@supabase/ssr` vía el cookieStore.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // Validar `next` para evitar Open Redirect (solo rutas internas).
  const next = rutaInternaSegura(searchParams.get("next"));

  const supabase = await createClient();

  // Confirmación de correo (token_hash + type).
  if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // OAuth / magic link (code).
  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // Si no hay parámetros válidos o el canje falla, volvemos al login con aviso.
  return NextResponse.redirect(`${origin}/login?error=auth`);
}

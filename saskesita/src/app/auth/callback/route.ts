import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rutaInternaSegura } from "@/lib/auth/rutas";

/**
 * Route Handler del callback de OAuth y de confirmación por correo.
 *
 * Supabase regresa aquí con un `code` (flujo PKCE) que intercambiamos por una
 * sesión. Tras canjearlo, redirigimos al destino indicado en `next` (o al
 * panel por defecto). Las cookies de sesión las escribe el cliente de
 * `@supabase/ssr` a través del `cookieStore`.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  // Validar `next` para evitar Open Redirect (solo rutas internas).
  const next = rutaInternaSegura(searchParams.get("next"));

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`);
    }
  }

  // Si no hay código o el canje falla, volvemos al login con un aviso.
  return NextResponse.redirect(`${origin}/login?error=auth`);
}

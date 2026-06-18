import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType, SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { rutaInternaSegura } from "@/lib/auth/rutas";

/**
 * Resuelve el destino por ROL tras establecer la sesión, igual que el login por
 * correo: consulta `usuarios_admin` con el `auth.uid()`. Staff activo → `/panel`;
 * cualquier otro caso (cliente, sin sesión, error) → `/cuenta`. Debe llamarse
 * SOLO después de que la sesión ya esté creada (verifyOtp / exchangeCode).
 */
async function destinoPorRol(supabase: SupabaseClient): Promise<string> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "/cuenta";

  const { data: admin } = await supabase
    .from("usuarios_admin")
    .select("id")
    .eq("auth_user_id", user.id)
    .eq("activo", true)
    .maybeSingle();

  return admin ? "/panel" : "/cuenta";
}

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
 *  - Si NO vino `next`: se resuelve por ROL (staff → `/panel`, cliente → `/cuenta`),
 *    como hace `iniciarSesion`. Importa para el cutover de confirmación de correo.
 *
 * Las cookies de sesión las escribe `@supabase/ssr` vía el cookieStore.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  // `next` CRUDO: solo si el cliente lo envió. `null` significa "decide por rol".
  // No lo saneamos aún para poder distinguir "no vino" de "vino inválido".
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

/**
 * Decide la ruta interna final ya con la sesión creada. Centraliza las tres
 * reglas (recovery forzado, `next` explícito seguro, fallback por rol) para no
 * duplicarlas entre la rama de `verifyOtp` y la de `exchangeCodeForSession`.
 */
async function resolverDestino(
  supabase: SupabaseClient,
  type: EmailOtpType | null,
  nextCrudo: string | null,
): Promise<string> {
  // Recuperación de contraseña: SIEMPRE a `/restablecer`, ignorando `next`.
  if (type === "recovery") return "/restablecer";

  // Si el cliente envió un `next` explícito, lo respetamos validándolo contra
  // Open Redirect (cae a `/cuenta` si fuera inválido).
  if (nextCrudo) return rutaInternaSegura(nextCrudo);

  // Sin `next` explícito (confirmación de correo nueva, OAuth): por rol.
  return destinoPorRol(supabase);
}

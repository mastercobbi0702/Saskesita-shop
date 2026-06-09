import type { User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";

/**
 * Devuelve el usuario autenticado (validado contra el servidor de Auth) o
 * `null` si no hay sesión. Pensado para Server Components, Server Actions y
 * Route Handlers.
 *
 * Usa `getUser()` (no `getSession()`) porque verifica el token con Supabase
 * en lugar de confiar en la cookie sin validar.
 */
export async function obtenerUsuario(): Promise<User | null> {
  // Si faltan las variables de entorno, evitamos crear el cliente para no
  // romper el build/arranque; simplemente no hay usuario.
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return null;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return user ?? null;
}

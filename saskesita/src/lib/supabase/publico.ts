import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";

/**
 * Cliente de Supabase SIN cookies, con la anon key pública.
 *
 * Pensado para lecturas PÚBLICAS que no dependen del usuario (catálogo,
 * configuración pública del checkout). A diferencia de `@/lib/supabase/server`,
 * este cliente NO lee `cookies()`/`headers()`, por lo que es seguro usarlo
 * dentro del callback de `unstable_cache` (que prohíbe acceder a datos de
 * request). El RLS sobre la anon key sigue garantizando que solo se expongan
 * productos `activo` y la config pública.
 *
 * Devuelve `null` cuando faltan las variables de entorno (p. ej. un build de CI
 * sin secretos): así las lecturas públicas devuelven vacío en vez de reventar
 * el build al prerenderizar (la app está pensada para tolerar env ausente).
 */
export function crearClientePublico(): SupabaseClient<Database> | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return null;
  return createClient<Database>(url, anon, {
    // Sin sesión persistente: estas lecturas son anónimas e idénticas para todos.
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

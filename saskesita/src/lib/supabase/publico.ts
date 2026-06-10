import { createClient } from "@supabase/supabase-js";

/**
 * Cliente de Supabase SIN cookies, con la anon key pública.
 *
 * Pensado para lecturas PÚBLICAS que no dependen del usuario (catálogo,
 * configuración pública del checkout). A diferencia de `@/lib/supabase/server`,
 * este cliente NO lee `cookies()`/`headers()`, por lo que es seguro usarlo
 * dentro del callback de `unstable_cache` (que prohíbe acceder a datos de
 * request). El RLS sobre la anon key sigue garantizando que solo se expongan
 * productos `activo` y la config pública.
 */
export function crearClientePublico() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      // Sin sesión persistente: estas lecturas son anónimas e idénticas para todos.
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

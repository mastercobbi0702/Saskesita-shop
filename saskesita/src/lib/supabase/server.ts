import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

import { env } from "@/lib/env";
import type { Database } from "@/types/supabase";

/**
 * Cliente de Supabase para Server Components, Server Actions y Route Handlers.
 * En Next.js 16 `cookies()` es asíncrono, por eso esta función es async.
 */
export async function createClient() {
  const cookieStore = await cookies();

  // Vars desde el entorno validado (con fallback a `process.env` si la
  // validación falló en build de CI). El `!` conserva el guard de tipos: si
  // faltan, `createServerClient` falla en runtime igual que antes.
  const url =
    env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anonKey =
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Llamado desde un Server Component: se puede ignorar si hay middleware
          // que refresca la sesión.
        }
      },
    },
  });
}

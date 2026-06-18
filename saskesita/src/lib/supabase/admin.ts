import "server-only";
import { createClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";
import type { Database } from "@/types/supabase";

/**
 * Cliente de Supabase con `service_role` (omite RLS). USO EXCLUSIVO server-side
 * de confianza: webhooks verificados (p.ej. Mercado Pago). NUNCA debe llegar al
 * navegador (`import 'server-only'` lo garantiza). Devuelve `null` si no está
 * configurada la clave (el MVP funciona sin ella; solo el auto-confirmado de
 * pagos externos la requiere).
 */
export function crearClienteAdmin() {
  // Leemos del entorno validado; conservamos el fallback a `process.env` por si
  // la validación falló (build de CI) y el guard de abajo cubre los ausentes.
  const url =
    env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

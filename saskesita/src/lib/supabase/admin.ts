import { createClient } from "@supabase/supabase-js";

/**
 * Cliente de Supabase con `service_role` (omite RLS). USO EXCLUSIVO server-side
 * de confianza: webhooks verificados (p.ej. Mercado Pago). NUNCA debe llegar al
 * navegador. Devuelve `null` si no está configurada la clave (el MVP funciona
 * sin ella; solo el auto-confirmado de pagos externos la requiere).
 */
export function crearClienteAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

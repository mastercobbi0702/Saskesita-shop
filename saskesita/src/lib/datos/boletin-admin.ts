import { createClient } from "@/lib/supabase/server";

/**
 * Lectura de suscriptores del boletín para el panel (solo la administradora, vía
 * la política RLS `suscriptores_lee_administradora` de la 0045). Solo lectura.
 */

export interface Suscriptor {
  id: string;
  email: string;
  activo: boolean;
  creado_en: string;
}

/** Lista los suscriptores del boletín, los más recientes primero. */
export async function listarSuscriptores(): Promise<Suscriptor[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("suscriptores")
    .select("id, email, activo, creado_en")
    .order("creado_en", { ascending: false });

  if (error || !data) return [];
  return data as Suscriptor[];
}

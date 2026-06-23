import { createClient } from "@/lib/supabase/server";

/**
 * Lectura de cupones para el panel (solo admin, vía RLS `cupones_admin_all`).
 * Solo lectura; las escrituras viven en `acciones-cupones.ts`.
 */

export interface CuponAdmin {
  id: string;
  codigo: string;
  tipo: string | null;
  valor: number | null;
  minimo_compra: number;
  activo: boolean;
  usos_maximos: number | null;
  usos_actuales: number;
  expira_en: string | null;
}

/** Lista todos los cupones, los más recientes primero. */
export async function listarCupones(): Promise<CuponAdmin[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("cupones")
    .select(
      "id, codigo, tipo, valor, minimo_compra, activo, usos_maximos, usos_actuales, expira_en",
    )
    .order("creado_en", { ascending: false });

  if (error || !data) return [];
  return data as CuponAdmin[];
}

import { createClient } from "@/lib/supabase/server";

/**
 * Lecturas de categorías para el panel (lado servidor).
 *
 * El admin autenticado lee todo vía la política RLS `categorias_admin_all`
 * (0005). Solo lecturas; las escrituras viven en `acciones-categorias.ts`.
 */

/** Categoría con su conteo de productos, para la gestión del panel. */
export interface CategoriaAdmin {
  id: string;
  nombre: string;
  slug: string;
  orden: number;
  icono: string | null;
  activo: boolean;
  numProductos: number;
}

interface RowCategoriaAdmin {
  id: string;
  nombre: string;
  slug: string;
  orden: number;
  icono: string | null;
  activo: boolean;
  productos: { count: number }[] | null;
}

/**
 * Lista TODAS las categorías (incluidas las inactivas), ordenadas por `orden`
 * y luego nombre, con el número de productos asociados a cada una (para avisar
 * antes de borrar).
 */
export async function listarCategoriasAdmin(): Promise<CategoriaAdmin[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("categorias")
    .select("id, nombre, slug, orden, icono, activo, productos(count)")
    .order("orden", { ascending: true })
    .order("nombre", { ascending: true });

  if (error || !data) return [];

  return (data as unknown as RowCategoriaAdmin[]).map((c) => ({
    id: c.id,
    nombre: c.nombre,
    slug: c.slug,
    orden: c.orden,
    icono: c.icono ?? null,
    activo: c.activo,
    numProductos: c.productos?.[0]?.count ?? 0,
  }));
}

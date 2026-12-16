import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { TipoEtiqueta } from "@/lib/datos/etiquetas-catalogo";

/**
 * Lecturas de Series y Fabricantes para el panel (lado servidor). La
 * administradora lee todo (también las series ocultas) por `*_admin_all`.
 */

export interface EtiquetaAdmin {
  id: string;
  nombre: string;
  slug: string;
  alias: string[];
  /** Solo series; los fabricantes siempre cuentan como activos. */
  activo: boolean;
  enPortada: boolean;
  orden: number;
  imagen: string | null;
  numProductos: number;
}

/** Opción de los selects del editor de producto. */
export interface OpcionEtiqueta {
  id: string;
  nombre: string;
}

interface Fila {
  id: string;
  nombre: string;
  slug: string;
  alias: string[] | null;
  activo?: boolean;
  en_portada?: boolean;
  orden?: number;
  imagen?: string | null;
  productos: { count: number }[] | null;
}

/** Todas las series o fabricantes, con su número de productos (para avisar antes de borrar). */
export async function listarEtiquetasAdmin(
  tipo: TipoEtiqueta,
): Promise<EtiquetaAdmin[]> {
  const sb = (await createClient()) as unknown as SupabaseClient;
  const columnas =
    tipo === "franquicias"
      ? "id, nombre, slug, alias, activo, en_portada, orden, imagen, productos(count)"
      : "id, nombre, slug, alias, productos(count)";
  let consulta = sb.from(tipo).select(columnas);
  if (tipo === "franquicias") consulta = consulta.order("orden", { ascending: true });
  const { data, error } = await consulta.order("nombre", { ascending: true });
  if (error || !data) return [];

  // `unknown` primero: el tipo del select se calcula a partir del texto de las columnas.
  return (data as unknown as Fila[]).map((f) => ({
    id: f.id,
    nombre: f.nombre,
    slug: f.slug,
    alias: f.alias ?? [],
    activo: f.activo ?? true,
    enPortada: f.en_portada ?? false,
    orden: f.orden ?? 0,
    imagen: f.imagen ?? null,
    numProductos: f.productos?.[0]?.count ?? 0,
  }));
}

/** Opciones para el editor de producto; las series ocultas se marcan. */
export async function listarOpcionesEtiqueta(
  tipo: TipoEtiqueta,
): Promise<OpcionEtiqueta[]> {
  return (await listarEtiquetasAdmin(tipo)).map((e) => ({
    id: e.id,
    nombre: e.activo ? e.nombre : `${e.nombre} (oculta)`,
  }));
}

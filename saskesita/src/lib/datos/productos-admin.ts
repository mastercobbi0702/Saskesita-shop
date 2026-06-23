import { createClient } from "@/lib/supabase/server";
import type {
  AnticipoPct,
  AtributoFicha,
  CategoriaRow,
  EstadoProducto,
} from "@/types/database";

/** Lee de forma tolerante el jsonb `atributos` (arreglo de {etiqueta, valor}). */
function leerAtributos(v: unknown): AtributoFicha[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (a): a is { etiqueta?: unknown; valor?: unknown } =>
        typeof a === "object" && a !== null,
    )
    .map((a) => ({
      etiqueta: typeof a.etiqueta === "string" ? a.etiqueta : "",
      valor: typeof a.valor === "string" ? a.valor : "",
    }))
    .filter((a) => a.etiqueta !== "" || a.valor !== "");
}

/**
 * Lecturas para el alta/edición de productos del panel (lado servidor).
 *
 * El admin autenticado lee todo vía las políticas RLS `*_admin_all`, así que
 * basta con el cliente normal de servidor (anon key + sesión). Solo lecturas;
 * las escrituras viven en `acciones-productos.ts`.
 */

// ---------------------------------------------------------------------------
// Categorías (para el selector del formulario)
// ---------------------------------------------------------------------------

/** Categoría reducida para poblar el selector del formulario. */
export interface CategoriaOpcion {
  id: string;
  nombre: string;
}

/** Lista de categorías ordenadas (por `orden`, luego nombre) para el selector. */
export async function listarCategorias(): Promise<CategoriaOpcion[]> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("categorias")
    .select("id, nombre, orden")
    .order("orden", { ascending: true })
    .order("nombre", { ascending: true });

  if (error || !data) return [];

  return (data as Pick<CategoriaRow, "id" | "nombre" | "orden">[]).map((c) => ({
    id: c.id,
    nombre: c.nombre,
  }));
}

// ---------------------------------------------------------------------------
// Producto + variantes + stock (para precargar el formulario de edición)
// ---------------------------------------------------------------------------

/** Variante con su stock, lista para precargar una fila del formulario. */
export interface VarianteParaEditar {
  id: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precioOverride: number | null;
  stock: number;
}

/** Producto completo (datos + variantes + stock) para el formulario de edición. */
export interface ProductoParaEditar {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  marca: string | null;
  atributos: AtributoFicha[];
  categoriaId: string | null;
  precioBase: number;
  estado: EstadoProducto;
  esPreventa: boolean;
  anticipoPct: AnticipoPct | null;
  fechaEstimadaLlegada: string | null;
  /** URLs públicas de las imágenes del producto (bucket `productos`). */
  imagenes: string[];
  variantes: VarianteParaEditar[];
}

interface ProductoEdicionRow {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  marca: string | null;
  atributos: unknown;
  categoria_id: string | null;
  precio_base: number;
  estado: EstadoProducto;
  es_preventa: boolean;
  anticipo_pct: AnticipoPct | null;
  fecha_estimada_llegada: string | null;
  imagenes: string[] | null;
  variantes:
    | {
        id: string;
        talla: string | null;
        color: string | null;
        sku: string | null;
        precio_override: number | null;
        creado_en: string;
        inventario: { stock_actual: number } | null;
      }[]
    | null;
}

/**
 * Carga un producto con sus variantes y el stock de cada una. Devuelve `null`
 * si no existe. Las variantes salen en orden de creación (estable con el alta).
 */
export async function obtenerProductoParaEditar(
  id: string,
): Promise<ProductoParaEditar | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("productos")
    .select(
      "id, nombre, slug, descripcion, marca, atributos, categoria_id, precio_base, estado, es_preventa, anticipo_pct, fecha_estimada_llegada, imagenes, " +
        "variantes(id, talla, color, sku, precio_override, creado_en, inventario(stock_actual))",
    )
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;

  const fila = data as unknown as ProductoEdicionRow;

  const variantes: VarianteParaEditar[] = (fila.variantes ?? [])
    .slice()
    .sort((a, b) => a.creado_en.localeCompare(b.creado_en))
    .map((v) => ({
      id: v.id,
      talla: v.talla,
      color: v.color,
      sku: v.sku,
      precioOverride: v.precio_override,
      stock: v.inventario?.stock_actual ?? 0,
    }));

  return {
    id: fila.id,
    nombre: fila.nombre,
    slug: fila.slug,
    descripcion: fila.descripcion,
    marca: fila.marca,
    atributos: leerAtributos(fila.atributos),
    categoriaId: fila.categoria_id,
    precioBase: fila.precio_base,
    estado: fila.estado,
    esPreventa: fila.es_preventa,
    anticipoPct: fila.anticipo_pct,
    fechaEstimadaLlegada: fila.fecha_estimada_llegada,
    imagenes: fila.imagenes ?? [],
    variantes,
  };
}

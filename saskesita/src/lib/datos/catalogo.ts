import { createClient } from "@/lib/supabase/server";
import type { Producto } from "@/components/tienda/TarjetaProducto";

/**
 * Capa de acceso a datos del catálogo (lado servidor).
 * Lee de Supabase con la anon key; el RLS garantiza que solo se expongan
 * productos `activo` y sus variantes/inventario.
 */

export interface CategoriaRow {
  id: string;
  nombre: string;
  slug: string;
  orden: number;
}

const EMOJIS_CATEGORIA: Record<string, string> = {
  figuras: "🎎",
  peluches: "🧸",
  accesorios: "🎁",
  mangas: "📚",
};

/** Emoji marcador según la categoría (mientras no haya fotos reales). */
export function emojiPorCategoria(slug?: string | null): string {
  return (slug && EMOJIS_CATEGORIA[slug]) || "🎀";
}

/** Formatea un precio a estilo mexicano: 1,234.00 (sin símbolo). */
export function formatearPrecio(n: number): string {
  return new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

// ---- Tipos crudos de las filas que regresa Supabase ----
interface RowInventario {
  stock_actual: number;
}
interface RowVariante {
  id?: string;
  talla?: string | null;
  color?: string | null;
  sku?: string | null;
  precio_override: number | null;
  activo?: boolean;
  inventario: RowInventario | RowInventario[] | null;
}
interface RowCategoria {
  nombre: string;
  slug: string;
}
interface RowProducto {
  id: string;
  nombre: string;
  slug: string;
  descripcion?: string | null;
  precio_base: number;
  es_preventa: boolean;
  anticipo_pct: number | null;
  fecha_estimada_llegada?: string | null;
  imagenes?: string[] | null;
  categorias: RowCategoria | RowCategoria[] | null;
  variantes: RowVariante[] | null;
}

/** Normaliza un embed que puede venir como objeto o arreglo (Supabase). */
function uno<T>(valor: T | T[] | null | undefined): T | null {
  if (Array.isArray(valor)) return valor[0] ?? null;
  return valor ?? null;
}

function stockDeVariante(v: RowVariante): number {
  const inv = uno(v.inventario);
  return inv?.stock_actual ?? 0;
}

function stockTotal(row: RowProducto): number {
  return (row.variantes ?? []).reduce((s, v) => s + stockDeVariante(v), 0);
}

function precioDesde(row: RowProducto): number {
  const precios = (row.variantes ?? [])
    .map((v) => v.precio_override ?? row.precio_base)
    .filter((p): p is number => typeof p === "number");
  return precios.length ? Math.min(...precios) : row.precio_base;
}

/** Convierte una fila de producto en los datos de su tarjeta. */
function aTarjeta(row: RowProducto): Producto {
  const cat = uno(row.categorias);
  return {
    id: row.id,
    emoji: emojiPorCategoria(cat?.slug),
    categoria: cat?.nombre ?? "Producto",
    nombre: row.nombre,
    precio: formatearPrecio(precioDesde(row)),
    preventa: row.es_preventa,
    anticipo: row.es_preventa && row.anticipo_pct ? `anticipo ${row.anticipo_pct}%` : undefined,
    href: `/producto/${row.slug}`,
    imagen: row.imagenes?.[0] ?? null,
  };
}

const SELECT_TARJETA =
  "id,nombre,slug,precio_base,es_preventa,anticipo_pct,imagenes,categorias(nombre,slug),variantes(precio_override,inventario(stock_actual))";

export interface FiltrosCatalogo {
  categoria?: string; // slug
  orden?: "nuevos" | "precio_asc" | "precio_desc";
  preventa?: boolean;
  disponibles?: boolean;
  q?: string; // texto de búsqueda por nombre
}

/** Lista las categorías para los menús/filtros. */
export async function obtenerCategorias(): Promise<CategoriaRow[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("categorias")
    .select("id,nombre,slug,orden")
    .order("orden");
  return (data as CategoriaRow[] | null) ?? [];
}

/** Lista productos activos del catálogo, con filtros opcionales. */
export async function listarProductos(
  filtros: FiltrosCatalogo = {},
): Promise<Producto[]> {
  const supabase = await createClient();

  let categoriaId: string | undefined;
  if (filtros.categoria) {
    const { data: cat } = await supabase
      .from("categorias")
      .select("id")
      .eq("slug", filtros.categoria)
      .maybeSingle();
    if (!cat) return [];
    categoriaId = (cat as { id: string }).id;
  }

  let q = supabase.from("productos").select(SELECT_TARJETA).eq("estado", "activo");
  if (categoriaId) q = q.eq("categoria_id", categoriaId);
  if (filtros.preventa) q = q.eq("es_preventa", true);
  // Búsqueda por nombre (insensible a mayúsculas) si llega texto.
  const termino = filtros.q?.trim();
  if (termino) q = q.ilike("nombre", `%${termino}%`);

  if (filtros.orden === "precio_asc") q = q.order("precio_base", { ascending: true });
  else if (filtros.orden === "precio_desc") q = q.order("precio_base", { ascending: false });
  else q = q.order("creado_en", { ascending: false });

  const { data, error } = await q;
  if (error || !data) return [];

  const rows = data as RowProducto[];
  const filtradas = filtros.disponibles
    ? rows.filter((r) => stockTotal(r) > 0)
    : rows;
  return filtradas.map(aTarjeta);
}

/** Productos más recientes (para la sección "Novedades" del inicio). */
export async function listarNovedades(limite = 4): Promise<Producto[]> {
  const productos = await listarProductos({ orden: "nuevos" });
  return productos.slice(0, limite);
}

/** Productos en preventa (para la sección "En preventa" del inicio). */
export async function listarPreventas(limite = 4): Promise<Producto[]> {
  const productos = await listarProductos({ preventa: true });
  return productos.slice(0, limite);
}

// ---- Detalle de producto ----
export interface VarianteDetalle {
  id: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precio: number;
  stock: number;
}
export interface ProductoDetalle {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  precioBase: number;
  esPreventa: boolean;
  anticipoPct: number | null;
  fechaEstimada: string | null;
  categoriaNombre: string;
  categoriaSlug: string | null;
  emoji: string;
  imagenes: string[];
  variantes: VarianteDetalle[];
  stockTotal: number;
}

/** Obtiene un producto activo por su slug, con variantes e inventario. */
export async function obtenerProductoPorSlug(
  slug: string,
): Promise<ProductoDetalle | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("productos")
    .select(
      "id,nombre,slug,descripcion,precio_base,es_preventa,anticipo_pct,fecha_estimada_llegada,imagenes,categorias(nombre,slug),variantes(id,talla,color,sku,precio_override,activo,inventario(stock_actual))",
    )
    .eq("slug", slug)
    .eq("estado", "activo")
    .maybeSingle();

  if (!data) return null;
  const row = data as RowProducto;
  const cat = uno(row.categorias);

  const variantes: VarianteDetalle[] = (row.variantes ?? [])
    .filter((v) => v.activo !== false)
    .map((v) => ({
      id: v.id as string,
      talla: v.talla ?? null,
      color: v.color ?? null,
      sku: v.sku ?? null,
      precio: v.precio_override ?? row.precio_base,
      stock: stockDeVariante(v),
    }));

  return {
    id: row.id,
    nombre: row.nombre,
    slug: row.slug,
    descripcion: row.descripcion ?? null,
    precioBase: row.precio_base,
    esPreventa: row.es_preventa,
    anticipoPct: row.anticipo_pct,
    fechaEstimada: row.fecha_estimada_llegada ?? null,
    categoriaNombre: cat?.nombre ?? "Producto",
    categoriaSlug: cat?.slug ?? null,
    emoji: emojiPorCategoria(cat?.slug),
    imagenes: row.imagenes ?? [],
    variantes,
    stockTotal: variantes.reduce((s, v) => s + v.stock, 0),
  };
}

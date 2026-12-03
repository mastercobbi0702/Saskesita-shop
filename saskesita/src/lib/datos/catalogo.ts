import { cache } from "react";
import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import { formatearPrecio } from "@/lib/formato";
import { log } from "@/lib/log";
import { REVALIDATE_CATALOGO_S, REVALIDATE_ESTABLE_S } from "@/lib/constantes";
import type { Producto } from "@/components/tienda/TarjetaProducto";
import type { AtributoFicha } from "@/types/database";
import type { MotivoNoComprable } from "@/lib/tienda/avisame";

// Re-exportado para los consumidores que ya importan `formatearPrecio` desde
// este módulo (p. ej. la página de detalle de producto). La implementación
// vive en `@/lib/formato` (única fuente de verdad, ARCH-05/CQ-05).
export { formatearPrecio };

/**
 * Capa de acceso a datos del catálogo (lado servidor).
 * Lee de Supabase con la anon key; el RLS garantiza que solo se expongan
 * productos `activo` y sus variantes/inventario.
 *
 * CACHÉ: el catálogo es público e idéntico para todos los visitantes, así que
 * sus lecturas se cachean con `unstable_cache` (revalidate 60 s) para no golpear
 * Supabase en cada visita. El callback de `unstable_cache` NO puede leer
 * cookies/headers, por eso usamos `crearClientePublico()` (anon, sin cookies)
 * en lugar del cliente server con cookies.
 */

export interface CategoriaRow {
  id: string;
  nombre: string;
  slug: string;
  orden: number;
  icono: string | null;
}

/** Lee de forma tolerante el jsonb `atributos` (arreglo de {etiqueta, valor}),
 *  descartando filas vacías o mal formadas. */
function leerAtributos(v: unknown): AtributoFicha[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter(
      (a): a is { etiqueta?: unknown; valor?: unknown } =>
        typeof a === "object" && a !== null,
    )
    .map((a) => ({
      etiqueta: typeof a.etiqueta === "string" ? a.etiqueta.trim() : "",
      valor: typeof a.valor === "string" ? a.valor.trim() : "",
    }))
    .filter((a) => a.etiqueta !== "" || a.valor !== "");
}

// ---- Tipos crudos de las filas que regresa Supabase ----
interface RowInventario {
  stock_actual: number;
  // Unidades comprometidas por pedidos sin pagar (reserva temporal). La tienda
  // pública NO debe poder vender lo reservado, así que el stock visible para el
  // cliente es el DISPONIBLE = stock_actual - stock_reservado (ver
  // `stockDeVariante`). El panel admin sigue viendo `stock_actual` real.
  stock_reservado: number;
}
interface RowVariante {
  id?: string;
  talla?: string | null;
  color?: string | null;
  sku?: string | null;
  precio_override: number | null;
  activo?: boolean;
  detalles_empaque?: string | null;
  inventario: RowInventario | RowInventario[] | null;
}
interface RowCategoria {
  nombre: string;
  slug: string;
  icono?: string | null;
}
interface RowEtiqueta {
  nombre: string;
  slug: string;
}
interface RowProducto {
  id: string;
  nombre: string;
  slug: string;
  descripcion?: string | null;
  marca?: string | null;
  atributos?: unknown;
  precio_base: number;
  es_preventa: boolean;
  anticipo_pct: number | null;
  anticipo_minimo_monto?: number | null;
  pais_origen?: string | null;
  fecha_estimada_llegada?: string | null;
  imagenes?: string[] | null;
  categorias: RowCategoria | RowCategoria[] | null;
  variantes: RowVariante[] | null;
  // M1 (fase 7a): solo en la ficha; ausentes en la versión de compatibilidad.
  escala?: string | null;
  altura_cm?: number | null;
  material?: string | null;
  fabricante?: RowEtiqueta | RowEtiqueta[] | null;
  franquicia?: RowEtiqueta | RowEtiqueta[] | null;
}

/** Normaliza un embed que puede venir como objeto o arreglo (Supabase). */
function uno<T>(valor: T | T[] | null | undefined): T | null {
  if (Array.isArray(valor)) return valor[0] ?? null;
  return valor ?? null;
}

/**
 * Stock DISPONIBLE para la tienda pública = stock_actual - stock_reservado.
 * Nunca devuelve negativo (la BD garantiza stock_reservado <= stock_actual en
 * la práctica, pero acotamos por seguridad). El panel admin NO usa esta función:
 * allá se muestra `stock_actual` real.
 */
function stockDeVariante(v: RowVariante): number {
  const inv = uno(v.inventario);
  if (!inv) return 0;
  const disponible = (inv.stock_actual ?? 0) - (inv.stock_reservado ?? 0);
  return Math.max(0, disponible);
}

/** Variantes VIGENTES (C-011): las retiradas (`activo=false`) no cuentan en el
 *  catálogo público — su stock y precio no deben aparecer en la tarjeta. */
function variantesVigentes(row: RowProducto): RowVariante[] {
  return (row.variantes ?? []).filter((v) => v.activo !== false);
}

function stockTotal(row: RowProducto): number {
  return variantesVigentes(row).reduce((s, v) => s + stockDeVariante(v), 0);
}

function precioDesde(row: RowProducto): number {
  const precios = variantesVigentes(row)
    .map((v) => v.precio_override ?? row.precio_base)
    .filter((p): p is number => typeof p === "number");
  return precios.length ? Math.min(...precios) : row.precio_base;
}

/** Convierte una fila de producto en los datos de su tarjeta (Sección 3 §6). */
export function aTarjeta(row: RowProducto): Producto {
  const cat = uno(row.categorias);
  const disponible = stockTotal(row);
  // Agotado solo aplica a contado; las preventas se apartan sin stock físico.
  // M3 (fase 7b) y la fase 5 agregan «preventa_cerrada» y «cupo_lleno».
  const motivo: MotivoNoComprable | null = !row.es_preventa && disponible <= 0 ? "agotado" : null;
  return {
    id: row.id,
    categoria: cat?.nombre ?? "Producto",
    marca: row.marca ?? null,
    nombre: row.nombre,
    precio: formatearPrecio(precioDesde(row)),
    preventa: row.es_preventa,
    agotado: motivo === "agotado",
    motivoNoComprable: motivo,
    // Alimenta «¡Últimas N piezas!» (urgencia real).
    stockTotal: disponible,
    anticipo:
      row.es_preventa && row.anticipo_pct
        ? `anticipo ${row.anticipo_pct}%`
        : undefined,
    href: `/producto/${row.slug}`,
    imagen: row.imagenes?.[0] ?? null,
    imagen2: row.imagenes?.[1] ?? null,
    fechaEstimada: row.es_preventa ? (row.fecha_estimada_llegada ?? null) : null,
  };
}

const SELECT_TARJETA =
  "id,nombre,slug,marca,precio_base,es_preventa,anticipo_pct,fecha_estimada_llegada,imagenes,categorias(nombre,slug,icono),variantes(precio_override,activo,inventario(stock_actual,stock_reservado))";

export interface FiltrosCatalogo {
  categoria?: string; // slug
  orden?: "nuevos" | "precio_asc" | "precio_desc";
  preventa?: boolean;
  disponibles?: boolean;
  q?: string; // texto de búsqueda por nombre
}

/** Lista las categorías para los menús/filtros (sin caché, uso interno). */
async function obtenerCategoriasImpl(): Promise<CategoriaRow[]> {
  const supabase = crearClientePublico();
  if (!supabase) return [];
  const { data } = await supabase
    .from("categorias")
    .select("id,nombre,slug,orden,icono")
    .eq("activo", true)
    .order("orden");
  return (data as CategoriaRow[] | null) ?? [];
}

/**
 * Lista las categorías para los menús/filtros: cacheada 1 h (se invalida al
 * editarlas en el panel) y deduplicada dentro del request (Header y Footer).
 */
export const obtenerCategorias = cache(
  unstable_cache(obtenerCategoriasImpl, ["categorias"], {
    tags: ["catalogo", "categorias"],
    revalidate: REVALIDATE_ESTABLE_S,
  }),
);

/** Productos por página en el catálogo público (C-035: paginación). */
export const CATALOGO_POR_PAGINA = 24;

/**
 * Escapa los comodines de LIKE para tratar el texto de búsqueda de forma
 * LITERAL: `\`, `%` y `_` (metacaracteres de SQL LIKE) y `*` (que PostgREST
 * convierte en `%` antes de llegar a SQL). Sin esto, teclear `%`, `_` o `*` en
 * la búsqueda pública produce coincidencias arbitrarias (p. ej. `*` traería todo).
 */
function escaparLike(texto: string): string {
  return texto.replace(/[\\%_*]/g, "\\$&");
}

/**
 * Construye la consulta base del catálogo (filtros de categoría/preventa/texto y
 * orden), SIN ejecutarla. Devuelve `null` si se pidió una categoría inexistente.
 */
async function construirConsultaCatalogo(
  supabase: NonNullable<ReturnType<typeof crearClientePublico>>,
  filtros: FiltrosCatalogo,
) {
  let categoriaId: string | undefined;
  if (filtros.categoria) {
    const { data: cat } = await supabase
      .from("categorias")
      .select("id")
      .eq("slug", filtros.categoria)
      .maybeSingle();
    if (!cat) return null;
    categoriaId = (cat as { id: string }).id;
  }

  let q = supabase
    .from("productos")
    .select(SELECT_TARJETA)
    .eq("estado", "activo");
  if (categoriaId) q = q.eq("categoria_id", categoriaId);
  if (filtros.preventa) q = q.eq("es_preventa", true);
  // Búsqueda por nombre (insensible a mayúsculas) si llega texto. Se escapan los
  // comodines para tratar el texto del usuario de forma LITERAL (ver escaparLike).
  const termino = filtros.q?.trim();
  if (termino) q = q.ilike("nombre", `%${escaparLike(termino)}%`);

  if (filtros.orden === "precio_asc")
    q = q.order("precio_base", { ascending: true });
  else if (filtros.orden === "precio_desc")
    q = q.order("precio_base", { ascending: false });
  else q = q.order("creado_en", { ascending: false });

  // Envuelto en un objeto: el builder de Supabase es "thenable", y devolverlo
  // pelado desde una función async haría que `await` EJECUTE la consulta antes
  // de que podamos añadirle `.range()`.
  return { q };
}

/**
 * Oculta agotados: NUNCA listamos productos de CONTADO sin stock disponible;
 * las PREVENTAS sí se muestran (se reservan aun sin stock físico). El filtro
 * `disponibles` (chip) además exige stock real, ocultando preventas sin
 * existencias.
 */
function filtrarDisponibles(
  rows: RowProducto[],
  soloDisponibles: boolean,
): RowProducto[] {
  const sinAgotados = rows.filter((r) => r.es_preventa || stockTotal(r) > 0);
  return soloDisponibles
    ? sinAgotados.filter((r) => stockTotal(r) > 0)
    : sinAgotados;
}

async function listarProductosImpl(
  filtros: FiltrosCatalogo = {},
): Promise<Producto[]> {
  const supabase = crearClientePublico();
  if (!supabase) return [];
  const consulta = await construirConsultaCatalogo(supabase, filtros);
  if (!consulta) return [];
  const { q } = consulta;

  const { data, error } = await q;
  if (error || !data) return [];
  return filtrarDisponibles(data as RowProducto[], !!filtros.disponibles).map(
    aTarjeta,
  );
}

/**
 * C-035: variante PAGINADA para el catálogo público, que acota la consulta con
 * `.range()` en vez de traer TODO el catálogo. `hayMas` se estima sobre-leyendo
 * una fila: como los agotados se filtran en memoria, una página puede mostrar
 * ligeramente menos de `CATALOGO_POR_PAGINA` (aceptable en una boutique).
 */
async function listarProductosPaginadoImpl(
  filtros: FiltrosCatalogo,
  pagina: number,
  porPagina: number = CATALOGO_POR_PAGINA,
): Promise<{ productos: Producto[]; hayMas: boolean }> {
  const supabase = crearClientePublico();
  if (!supabase) return { productos: [], hayMas: false };
  const consulta = await construirConsultaCatalogo(supabase, filtros);
  if (!consulta) return { productos: [], hayMas: false };
  const { q } = consulta;

  const desde = (Math.max(1, pagina) - 1) * porPagina;
  // Sobre-lee 1 fila (rango de tamaño +1) para saber si hay página siguiente.
  const { data, error } = await q.range(desde, desde + porPagina);
  if (error || !data) return { productos: [], hayMas: false };

  const rows = data as RowProducto[];
  const hayMas = rows.length > porPagina;
  const productos = filtrarDisponibles(
    rows.slice(0, porPagina),
    !!filtros.disponibles,
  ).map(aTarjeta);
  return { productos, hayMas };
}

/**
 * Lista productos activos del catálogo, con filtros opcionales (cacheada 60 s).
 * `unstable_cache` incluye los argumentos en la clave, así que cada combinación
 * de filtros (categoría, orden, búsqueda, etc.) se cachea por separado.
 */
export const listarProductos = unstable_cache(
  listarProductosImpl,
  ["listar-productos"],
  { tags: ["catalogo", "productos"], revalidate: REVALIDATE_CATALOGO_S },
);

/** Catálogo PAGINADO (C-035). Cada (filtros, página) se cachea por separado. */
export const listarProductosPaginado = unstable_cache(
  listarProductosPaginadoImpl,
  ["listar-productos-paginado"],
  { tags: ["catalogo", "productos"], revalidate: REVALIDATE_CATALOGO_S },
);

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

type FilaDestacado = RowProducto & {
  franquicia?: { nombre: string } | { nombre: string }[] | null;
};

/** Producto del héroe (sin caché, uso interno). */
async function obtenerDestacadoPortadaImpl(): Promise<{ producto: Producto; serie: string | null } | null> {
  const supabase = crearClientePublico();
  if (!supabase) return null;
  const { data } = await supabase
    .from("productos")
    .select(`${SELECT_TARJETA},franquicia:franquicias(nombre)`)
    .eq("estado", "activo")
    .eq("destacado_portada", true)
    .maybeSingle();
  const row = data as unknown as FilaDestacado | null;
  // Sin foto no hay héroe destacado (el panel de la fase 6 solo deja destacar con foto).
  if (!row?.imagenes?.length) return null;
  return { producto: aTarjeta(row), serie: uno(row.franquicia)?.nombre ?? null };
}

/**
 * Producto del héroe de la portada (`productos.destacado_portada`, M1 de la
 * 7a), con su serie como etiqueta. Cacheado 60 s; la fase 6 invalida
 * `portada` al elegir otro.
 */
export const obtenerDestacadoPortada = unstable_cache(
  obtenerDestacadoPortadaImpl,
  ["destacado-portada"],
  { tags: ["catalogo", "productos", "portada"], revalidate: REVALIDATE_CATALOGO_S },
);

// ---- Detalle de producto ----
export interface VarianteDetalle {
  id: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precio: number;
  stock: number;
  /** Detalles del empaque (A.5, RL-13). */
  detallesEmpaque: string | null;
}
/** Fabricante o serie de un producto, como lo muestra la ficha. */
export interface EtiquetaFicha {
  nombre: string;
  slug: string;
}
export interface ProductoDetalle {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  marca: string | null;
  atributos: AtributoFicha[];
  precioBase: number;
  esPreventa: boolean;
  anticipoPct: number | null;
  anticipoMinimoMonto: number | null;
  /** País de origen (LFPC 33); null si la dueña no lo capturó. */
  paisOrigen: string | null;
  fechaEstimada: string | null;
  categoriaNombre: string;
  categoriaSlug: string | null;
  imagenes: string[];
  variantes: VarianteDetalle[];
  stockTotal: number;
  /** M1 (Sección 6 §1.2). null si no hay dato o si la base aún no tiene M1. */
  fabricante: EtiquetaFicha | null;
  franquicia: EtiquetaFicha | null;
  escala: string | null;
  alturaCm: number | null;
  material: string | null;
}

/** Lo que la ficha leía antes de M1: la versión de compatibilidad cae aquí. */
const SELECT_FICHA_ANTERIOR =
  "id,nombre,slug,descripcion,marca,atributos,precio_base,es_preventa,anticipo_pct,anticipo_minimo_monto,pais_origen,fecha_estimada_llegada,imagenes,categorias(nombre,slug,icono),variantes(id,talla,color,sku,precio_override,activo,detalles_empaque,inventario(stock_actual,stock_reservado))";

/** Ficha con el modelo de M1: especificaciones, fabricante y serie. */
const SELECT_FICHA = `${SELECT_FICHA_ANTERIOR},escala,altura_cm,material,fabricante:fabricantes(nombre,slug),franquicia:franquicias(nombre,slug)`;

/** ¿La base todavía no tiene M1? 42703: columna inexistente; PGRST200: relación (embed) inexistente. */
function esEsquemaFaltante(error: { code?: string } | null): boolean {
  return error?.code === "42703" || error?.code === "PGRST200";
}

function leerFicha(
  supabase: NonNullable<ReturnType<typeof crearClientePublico>>,
  slug: string,
  columnas: string,
) {
  return supabase
    .from("productos")
    .select(columnas)
    .eq("slug", slug)
    .eq("estado", "activo")
    .maybeSingle();
}

/** Detalle de producto por slug (sin caché, uso interno). */
async function obtenerProductoPorSlugImpl(
  slug: string,
): Promise<ProductoDetalle | null> {
  const supabase = crearClientePublico();
  if (!supabase) return null;

  let { data, error } = await leerFicha(supabase, slug, SELECT_FICHA);
  // shortcut: versión de compatibilidad de M1 (Sección 6 §1.7); se quita en un PR
  // aparte cuando /api/health lleve días en verde con M1 aplicada en producción.
  if (error && esEsquemaFaltante(error)) {
    log("error", "catalogo.migracion_faltante", {
      codigo: error.code,
      consulta: "ficha",
    });
    ({ data, error } = await leerFicha(supabase, slug, SELECT_FICHA_ANTERIOR));
  }
  // Un error NO se vuelve null: unstable_cache guardaría ese null 60 s y la
  // ficha daría 404 aunque el producto exista. Lanzar deja que actúe error.tsx.
  if (error) {
    throw new Error(
      `obtenerProductoPorSlug(${slug}): ${error.code ?? ""} ${error.message}`,
    );
  }
  if (!data) return null;
  const row = data as unknown as RowProducto;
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
      detallesEmpaque: v.detalles_empaque?.trim() || null,
    }));

  return {
    id: row.id,
    nombre: row.nombre,
    slug: row.slug,
    descripcion: row.descripcion ?? null,
    marca: row.marca ?? null,
    atributos: leerAtributos(row.atributos),
    precioBase: row.precio_base,
    esPreventa: row.es_preventa,
    anticipoPct: row.anticipo_pct,
    anticipoMinimoMonto: row.anticipo_minimo_monto ?? null,
    paisOrigen: row.pais_origen?.trim() || null,
    fechaEstimada: row.fecha_estimada_llegada ?? null,
    categoriaNombre: cat?.nombre ?? "Producto",
    categoriaSlug: cat?.slug ?? null,
    imagenes: row.imagenes ?? [],
    variantes,
    stockTotal: variantes.reduce((s, v) => s + v.stock, 0),
    fabricante: uno(row.fabricante),
    franquicia: uno(row.franquicia),
    escala: row.escala ?? null,
    alturaCm: row.altura_cm ?? null,
    material: row.material ?? null,
  };
}

/**
 * Obtiene un producto activo por su slug, con variantes, inventario y el modelo
 * de M1 (cacheada 60 s). Devuelve null solo si no existe; un error de la base
 * LANZA (no se cachea). El slug entra en la clave (vía argumentos) y en los tags,
 * por si más adelante se quiere invalidar un producto puntual con
 * `revalidateTag(["producto", slug])`.
 */
export const obtenerProductoPorSlug = unstable_cache(
  obtenerProductoPorSlugImpl,
  ["obtener-producto-por-slug"],
  { tags: ["catalogo", "productos"], revalidate: REVALIDATE_CATALOGO_S },
);

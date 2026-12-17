import { cache } from "react";
import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import { formatearPrecio } from "@/lib/formato";
import { log } from "@/lib/log";
import { REVALIDATE_CATALOGO_S, REVALIDATE_ESTABLE_S } from "@/lib/constantes";
import type { Producto } from "@/components/tienda/TarjetaProducto";
import type { AtributoFicha } from "@/types/database";
import type { MotivoNoComprable } from "@/lib/tienda/avisame";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { anticipoMinimo } from "@/lib/checkout/resumen";
import { MAX_IDS_FAVORITOS } from "@/lib/favoritos/refresco";
import { estadoPreventa, type EstadoPreventa } from "@/lib/preventas/estado";
import {
  aRpc,
  parsearFiltros,
  POR_PAGINA,
  type ExtrasRpc,
  type Filtros,
} from "@/lib/catalogo/filtros";
import {
  leerResultadoCatalogo,
  RESULTADO_VACIO,
  type ItemCatalogo,
  type ResultadoCatalogo,
} from "@/lib/catalogo/resultado";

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
  // Fase 5: solo en la lectura de favoritos (`tarjetasPorIds`).
  preventa_cierre_en?: string | null;
  preventa_cupo?: number | null;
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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Lo que además lee la lista de favoritos para dar la misma tarjeta que buscar_catalogo (0044). */
const SELECT_FAVORITOS = `${SELECT_TARJETA},anticipo_minimo_monto,preventa_cierre_en,preventa_cupo,fabricante:fabricantes(nombre,slug)`;

const MOTIVO_PREVENTA: Record<EstadoPreventa, MotivoNoComprable | null> = {
  abierta: null,
  cerrada: "preventa_cerrada",
  cupo_lleno: "cupo_lleno",
};

/**
 * Una fila de `productos` como un renglón de buscar_catalogo (0044: base0,
 * base1 e items), para que `tarjetaDeItem` dé la MISMA tarjeta que el catálogo:
 * agotado (contado), preventa cerrada o con el cupo lleno, y «Apártala con $X»
 * con el anticipo que cobra `crear_pedido`.
 */
function itemDeFila(row: RowProducto, lugaresRestantes: number | null, ahora: Date): ItemCatalogo {
  const precio = precioDesde(row);
  const stock = stockTotal(row);
  const cierreEn = row.preventa_cierre_en ?? null;
  const motivo: MotivoNoComprable | null = row.es_preventa
    ? MOTIVO_PREVENTA[estadoPreventa({ cierreEn, lugaresRestantes }, ahora)]
    : stock <= 0
      ? "agotado"
      : null;
  const cat = uno(row.categorias);
  const fab = uno(row.fabricante);
  const marca = row.marca?.trim();
  return {
    id: row.id,
    slug: row.slug,
    nombre: row.nombre,
    imagen: row.imagenes?.[0] ?? null,
    imagen2: row.imagenes?.[1] ?? null,
    precioDesde: precio,
    esPreventa: row.es_preventa,
    anticipoPct: row.anticipo_pct,
    anticipoDesde: row.es_preventa
      ? anticipoMinimo({
          precio,
          cantidad: 1,
          anticipoPct: row.anticipo_pct,
          anticipoMinimoMonto: row.anticipo_minimo_monto == null ? null : Number(row.anticipo_minimo_monto),
        })
      : null,
    stock,
    comprable: motivo === null,
    motivoNoComprable: motivo,
    llegada: row.fecha_estimada_llegada ?? null,
    categoria: cat ? { nombre: cat.nombre, slug: cat.slug, icono: cat.icono ?? null } : null,
    fabricante: fab ? { nombre: fab.nombre, slug: fab.slug } : marca ? { nombre: marca, slug: null } : null,
    franquicia: null, // la tarjeta no la usa
    cierreEn,
    lugaresRestantes,
  };
}

/**
 * B2 T12 · CAT-08/6 · Las tarjetas de HOY de los productos de una lista de
 * favoritos, SIN caché (la de 60 s del catálogo es justo lo que no sirve aquí).
 * Son las mismas que da el catálogo (`tarjetaDeItem`), con los motivos de
 * buscar_catalogo: agotado, preventa cerrada y cupo lleno (lugares de
 * `preventa_resumen`, que no responde con más de 100 ids).
 * Solo vuelven los activos: los desactivados y los que no existen no, y la
 * lista los quita. Como mucho `MAX_IDS_FAVORITOS` ids (lanza con más); los que
 * no son UUID (favoritos guardados a mano o muy viejos) no pueden existir y se omiten.
 */
export async function tarjetasPorIds(ids: string[]): Promise<Producto[]> {
  if (ids.length > MAX_IDS_FAVORITOS) throw new Error(`tarjetasPorIds: más de ${MAX_IDS_FAVORITOS} ids`);
  const validos = [...new Set(ids.filter((id) => UUID.test(id)))];
  if (validos.length === 0) return [];
  const supabase = crearClientePublico();
  if (!supabase) throw new Error("tarjetasPorIds: sin Supabase");
  const { data, error } = await supabase
    .from("productos")
    .select(SELECT_FAVORITOS)
    .in("id", validos)
    .eq("estado", "activo");
  if (error) throw new Error(`tarjetasPorIds: ${error.code ?? ""} ${error.message}`);
  const filas = (data ?? []) as unknown as RowProducto[];

  // Lugares que quedan, solo de las preventas con cupo (como `cupos` de 0044).
  const conCupo = filas.filter((r) => r.es_preventa && r.preventa_cupo != null).map((r) => r.id);
  const lugares = new Map<string, number | null>();
  if (conCupo.length > 0) {
    const { data: resumen, error: e } = await supabase.rpc("preventa_resumen", { p_producto_ids: conCupo });
    if (e) throw new Error(`tarjetasPorIds: preventa_resumen ${e.code ?? ""} ${e.message}`);
    for (const r of resumen ?? []) lugares.set(r.producto_id, r.lugares_restantes);
  }

  const ahora = new Date();
  return filas.map((r) => tarjetaDeItem(itemDeFila(r, lugares.get(r.id) ?? null, ahora)));
}

export interface FiltrosCatalogo {
  categoria?: string; // slug
  orden?: "nuevos" | "precio_asc" | "precio_desc";
  preventa?: boolean;
  disponibles?: boolean;
  q?: string; // texto de búsqueda por nombre
  /** Interruptor «Mostrar agotados» (Anexo A.4); por omisión, el de la configuración. */
  incluirAgotados?: boolean;
}

/** Lista las categorías para los menús/filtros (sin caché, uso interno). */
async function obtenerCategoriasImpl(): Promise<CategoriaRow[]> {
  const supabase = crearClientePublico();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("categorias")
    .select("id,nombre,slug,orden,icono")
    .eq("activo", true)
    .order("orden");
  // Lanza: un `[]` por error quedaría 1 h en la caché y la tienda web sin categorías.
  if (error) throw new Error(`obtenerCategorias: ${error.code} ${error.message}`);
  return (data as CategoriaRow[] | null) ?? [];
}

/**
 * Lista las categorías para los menús/filtros: cacheada 1 h (se invalida al
 * editarlas en el panel) y deduplicada dentro del request (Header y Footer).
 * LANZA ante un error, que así no se guarda en la caché: quien la usa lo
 * registra y pinta vacío solo en ese render.
 */
export const obtenerCategorias = cache(
  unstable_cache(obtenerCategoriasImpl, ["categorias"], {
    tags: ["catalogo", "categorias"],
    revalidate: REVALIDATE_ESTABLE_S,
  }),
);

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

// ---- Búsqueda: M2 · buscar_catalogo (Sección 6 §1.7) ----

/** Resultado de la RPC con las tarjetas listas para pintar. */
export interface ResultadoTienda extends ResultadoCatalogo {
  productos: Producto[];
}

/** Datos de la tarjeta a partir de un renglón de la RPC (Anexo A.4: comprable y motivo). */
export function tarjetaDeItem(it: ItemCatalogo): Producto {
  return {
    id: it.id,
    categoria: it.categoria?.nombre ?? "Producto",
    marca: it.fabricante?.nombre ?? null,
    nombre: it.nombre,
    precio: formatearPrecio(it.precioDesde),
    preventa: it.esPreventa,
    agotado: !it.comprable,
    comprable: it.comprable,
    motivoNoComprable: it.motivoNoComprable,
    stockTotal: it.stock,
    // «Apártala con $X» (spec §1.7): el monto mínimo, no el porcentaje.
    anticipo:
      it.esPreventa && it.anticipoDesde != null
        ? `Apártala con $${formatearPrecio(it.anticipoDesde)}`
        : undefined,
    llegada: it.llegada,
    cierreEn: it.cierreEn,
    href: `/producto/${it.slug}`,
    imagen: it.imagen,
    imagen2: it.imagen2, // la tarjeta de la fase 4 muestra la segunda foto al pasar el cursor
    fechaEstimada: it.esPreventa ? it.llegada : null, // y pinta la fecha con este campo
  };
}

/**
 * Consulta ANTERIOR (lista completa y filtro en memoria). Solo la usa la
 * versión de compatibilidad mientras M2 no esté aplicada; la Tarea 20 la quita.
 */
const listarLegado = unstable_cache(listarProductosImpl, ["listar-productos"], {
  tags: ["catalogo", "productos"],
  revalidate: REVALIDATE_CATALOGO_S,
});

/** Llama a la RPC con el payload canónico. El código de error viaja en el mensaje. */
async function rpcBuscarImpl(payload: string): Promise<unknown> {
  const supabase = crearClientePublico();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("buscar_catalogo", {
    p_filtros: JSON.parse(payload),
  });
  if (error) {
    throw new Error(`buscar_catalogo: ${error.code || "SIN_CODIGO"} ${error.message}`);
  }
  return data;
}

/** Sin q: 60 s en la caché de datos con la clave canónica. Con q no se cachea (spec §0, choque 10). */
const rpcBuscarCacheada = unstable_cache(rpcBuscarImpl, ["buscar-catalogo"], {
  tags: ["catalogo", "productos"],
  revalidate: REVALIDATE_CATALOGO_S,
});

/** Una sola lectura por request (generateMetadata y la página): la clave es el JSON. */
const rpcBuscar = cache(
  (payload: string, conQ: boolean): Promise<unknown> =>
    conQ ? rpcBuscarImpl(payload) : rpcBuscarCacheada(payload),
);

const SIN_RPC = new Set(["PGRST202", "42883"]);
const ENTRADA_INVALIDA = new Set(["22P05", "22P02"]);

/**
 * Catálogo, búsqueda, facetas y sugerencias en una ida (M2). Lee el
 * interruptor «Mostrar agotados» (Anexo A.4) de la configuración pública:
 * entra en el payload y por eso también en la clave de caché.
 * - Sin la RPC (PGRST202/42883): cae a la consulta anterior y lo registra
 *   (versión de compatibilidad, spec §5).
 * - Entrada que la base rechaza (22P05/22P02): resultado vacío.
 * - Cualquier otro error LANZA: nunca se pinta una página vacía con noindex.
 */
export async function buscarCatalogo(
  f: Filtros,
  extras: ExtrasRpc = {},
  opciones: { incluirAgotados?: boolean } = {},
): Promise<ResultadoTienda> {
  const incluir =
    opciones.incluirAgotados ?? (await obtenerConfigCheckout()).mostrarAgotados;
  const payload = JSON.stringify(aRpc(f, extras, incluir));
  try {
    const r = leerResultadoCatalogo(await rpcBuscar(payload, f.q !== ""));
    return { ...r, productos: r.items.map(tarjetaDeItem) };
  } catch (e) {
    const codigo =
      e instanceof Error ? (/^buscar_catalogo: (\S+)/.exec(e.message)?.[1] ?? "") : "";
    if (ENTRADA_INVALIDA.has(codigo)) {
      return { ...RESULTADO_VACIO, porPagina: extras.porPagina ?? POR_PAGINA, productos: [] };
    }
    if (!SIN_RPC.has(codigo)) throw e;
    log("error", "catalogo.migracion_faltante", { codigo, consulta: "buscar_catalogo" });
    return buscarLegado(f, extras);
  }
}

/** Versión de compatibilidad: la consulta de antes, paginada en memoria. */
async function buscarLegado(f: Filtros, extras: ExtrasRpc): Promise<ResultadoTienda> {
  const orden = extras.orden ?? f.orden;
  const todos = await listarLegado({
    q: f.q || undefined,
    categoria: f.categoria ?? undefined,
    preventa: f.tipo === "preventa",
    disponibles: f.tipo === "existencia",
    orden: orden === "precio_asc" || orden === "precio_desc" ? orden : "nuevos",
  });
  const porPagina = Math.min(Math.max(extras.porPagina ?? POR_PAGINA, 0), 48);
  const desde = (f.pagina - 1) * porPagina;
  return {
    ...RESULTADO_VACIO,
    total: todos.length,
    pagina: f.pagina,
    porPagina,
    productos: todos.slice(desde, desde + porPagina),
  };
}

/** Filtros de antes (sitemap, pruebas) al contrato de URL nuevo. */
function desdeLegado(f: FiltrosCatalogo): Filtros {
  return parsearFiltros({
    q: f.q,
    categoria: f.categoria,
    orden: f.orden,
    preventa: f.preventa ? "1" : undefined,
    disponibles: f.disponibles ? "1" : undefined,
  });
}

/** Contrato que se conserva (spec §1.7): una página con su total. */
export async function listarProductosPaginado(
  filtros: FiltrosCatalogo,
  pagina: number,
  porPagina: number = POR_PAGINA,
): Promise<{ productos: Producto[]; hayMas: boolean; total: number; totalPaginas: number }> {
  const r = await buscarCatalogo(
    { ...desdeLegado(filtros), pagina },
    { porPagina },
    { incluirAgotados: filtros.incluirAgotados },
  );
  const totalPaginas = Math.max(1, Math.ceil(r.total / Math.max(1, r.porPagina)));
  return { productos: r.productos, hayMas: pagina < totalPaginas, total: r.total, totalPaginas };
}

/**
 * TODOS los productos que cumplen los filtros, en páginas de 48 hasta llegar
 * al total (tope: 100 páginas). Lo usan el sitemap y las pruebas.
 */
export async function listarProductos(filtros: FiltrosCatalogo = {}): Promise<Producto[]> {
  const base = desdeLegado(filtros);
  const todos: Producto[] = [];
  for (let pagina = 1; pagina <= 100; pagina++) {
    const r = await buscarCatalogo(
      { ...base, pagina },
      { porPagina: 48 },
      { incluirAgotados: filtros.incluirAgotados },
    );
    todos.push(...r.productos);
    if (r.productos.length === 0 || todos.length >= r.total) break;
  }
  return todos;
}

export interface SerieRow {
  slug: string;
  nombre: string;
}

async function obtenerFranquiciasImpl(): Promise<SerieRow[]> {
  const supabase = crearClientePublico();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("franquicias")
    .select("slug,nombre")
    .eq("activo", true)
    .order("orden")
    .order("nombre");
  if (error) throw new Error(`obtenerFranquicias: ${error.code} ${error.message}`);
  return data ?? [];
}

/**
 * Series activas, para saber si un aterrizaje ?franquicia= existe (SEO, spec
 * §2.5). 1 h de caché; el gestor de Series (7a) revalida `franquicias`.
 * LANZA ante un error: quien la usa decide (la metadata lo toma como «válido»).
 */
export const obtenerFranquicias = cache(
  unstable_cache(obtenerFranquiciasImpl, ["franquicias"], {
    tags: ["catalogo", "franquicias"],
    revalidate: REVALIDATE_ESTABLE_S,
  }),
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

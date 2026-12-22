import type { Producto } from "@/components/tienda/TarjetaProducto";
import { FILTROS_VACIOS, parsearFiltros } from "@/lib/catalogo/filtros";
import type { FacetaSerie } from "@/lib/catalogo/resultado";
import { buscarCatalogo, type ResultadoTienda } from "@/lib/datos/catalogo";
import { capturarError } from "@/lib/observabilidad";

/**
 * Portada (Sección 6 §2.7): varias lecturas de buscar_catalogo SIN q (cada una
 * cacheada 60 s con su clave canónica), en paralelo. Si una sección falla, se
 * oculta y se registra: la portada nunca cae entera. Ya no baja el catálogo
 * entero dos veces, como hacían listarNovedades y listarPreventas.
 */

export interface HeroePortada {
  producto: Producto;
  /** Nombre de la serie: «Colección destacada · {serie}». */
  serie: string | null;
}

export interface Portada {
  heroe: HeroePortada | null;
  /** «Lo más nuevo» (4). */
  nuevos: Producto[];
  /** «Últimas piezas»: contado con 1 a 3 piezas (4). */
  ultimas: Producto[];
  /** «En preventa», por llegada (4). */
  preventas: Producto[];
  /** «Preventas por cerrar» (M3): abiertas que cierran en 7 días, la más próxima primero (4). */
  porCerrar: Producto[];
  /** «Colecciones por serie»; vacía = se muestra «Por categoría». */
  colecciones: FacetaSerie[];
}

const PREVENTAS = parsearFiltros({ preventa: "1" });

const LECTURAS = {
  destacado: () => buscarCatalogo(FILTROS_VACIOS, { destacado: true, porPagina: 1 }),
  // 12: de aquí sale también el héroe de respaldo (Supuesto 5 del plan).
  nuevos: () => buscarCatalogo(FILTROS_VACIOS, { orden: "nuevos", porPagina: 12 }),
  ultimas: () => buscarCatalogo(FILTROS_VACIOS, { orden: "ultimas", stockMax: 3, porPagina: 4 }),
  preventas: () => buscarCatalogo(PREVENTAS, { porPagina: 4 }),
  // 7 días, como fija la Sección 4; M3 solo devuelve las abiertas.
  porCerrar: () => buscarCatalogo(PREVENTAS, { orden: "cierre", cierreDias: 7, porPagina: 4 }),
  colecciones: () => buscarCatalogo(FILTROS_VACIOS, { porPagina: 0, facetas: true }),
} satisfies Record<string, () => Promise<ResultadoTienda>>;

type Seccion = keyof typeof LECTURAS;

/** Solo fotos del Storage de Supabase: la CSP (img-src) y next/image no aceptan otro origen. */
function imagenPermitida(url: string | null): string | null {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return url && base && url.startsWith(`${base}/storage/v1/object/public/`) ? url : null;
}

/**
 * Series de la portada (§2.7): con menos de 2 series con piezas, ninguna (se
 * muestra «Por categoría»); si no, las marcadas «en portada» por su orden y,
 * sin marcadas, las 6 con más piezas.
 */
export function elegirColecciones(series: FacetaSerie[]): FacetaSerie[] {
  if (series.length < 2) return [];
  const marcadas = series.filter((s) => s.enPortada);
  const elegidas =
    marcadas.length > 0
      ? [...marcadas].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, "es"))
      : [...series].sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, "es")).slice(0, 6);
  return elegidas.map((s) => ({ ...s, imagen: imagenPermitida(s.imagen) }));
}

/** El primer producto comprable con foto de una lectura, con su serie. */
function primeroConFoto(r: ResultadoTienda | undefined): HeroePortada | null {
  const i = r ? r.items.findIndex((it) => it.comprable && it.imagen) : -1;
  return r && i >= 0 ? { producto: r.productos[i], serie: r.items[i].franquicia?.nombre ?? null } : null;
}

/**
 * El héroe (inv:catalogo riesgo 8, M6): el destacado si se puede comprar y
 * tiene foto; si no (agotado, preventa cerrada o llena, sin foto), el primer
 * comprable con foto de «Lo más nuevo». Nunca anuncia algo que no se vende.
 */
export function elegirHeroe(
  destacado: ResultadoTienda | undefined,
  nuevos: ResultadoTienda | undefined,
): HeroePortada | null {
  const d = destacado?.items[0];
  return d?.comprable && d.imagen && destacado
    ? { producto: destacado.productos[0], serie: d.franquicia?.nombre ?? null }
    : primeroConFoto(nuevos);
}

const DIA_MS = 86_400_000;

/**
 * «Preventas por cerrar» (M3): solo las que SÍ cierran en los próximos 7 días.
 * Es la guarda contra una base con M2 y sin M3: M2 ignora `cierre_dias` y
 * convierte `orden: "cierre"` en «llegada», así que traería 4 preventas
 * cualesquiera, sin `cierre_en`, y la portada diría «Últimos días para apartar»
 * de piezas que no cierran pronto (una urgencia falsa; LFPC art. 32). Sin
 * `cierreEn` no hay prueba de que cierre, así que se descarta; si no queda
 * ninguna, la portada vuelve a «En preventa». También descarta las lejanas y
 * las que cerraron en los últimos 60 s de caché de la lectura.
 */
export function cierranEnSieteDias(productos: Producto[], ahora: number = Date.now()): Producto[] {
  return productos.filter((p) => {
    const t = p.cierreEn ? Date.parse(p.cierreEn) : NaN;
    return Number.isFinite(t) && t > ahora && t <= ahora + 7 * DIA_MS;
  });
}

export async function obtenerPortada(): Promise<Portada> {
  const secciones = Object.keys(LECTURAS) as Seccion[];
  const resultados = await Promise.allSettled(secciones.map((s) => LECTURAS[s]()));
  const r: Partial<Record<Seccion, ResultadoTienda>> = {};
  resultados.forEach((res, i) => {
    if (res.status === "fulfilled") r[secciones[i]] = res.value;
    else capturarError("portada.seccion_fallida", res.reason, { seccion: secciones[i] });
  });

  return {
    // El destacado si se puede comprar y tiene foto; si no, el comprable más nuevo con foto.
    heroe: elegirHeroe(r.destacado, r.nuevos),
    nuevos: r.nuevos?.productos.slice(0, 4) ?? [],
    ultimas: r.ultimas?.productos ?? [],
    preventas: r.preventas?.productos ?? [],
    // La guarda importa con M2 sin M3 (ver cierranEnSieteDias): nunca una urgencia falsa.
    porCerrar: cierranEnSieteDias(r.porCerrar?.productos ?? []),
    colecciones: elegirColecciones(r.colecciones?.facetas?.franquicias ?? []),
  };
}

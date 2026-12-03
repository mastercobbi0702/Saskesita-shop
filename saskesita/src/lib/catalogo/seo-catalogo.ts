import { DIMENSIONES, serializarFiltros, type Filtros } from "@/lib/catalogo/filtros";

/** Slugs activos; null = no se pudo leer la lista (el slug cuenta como válido). */
export interface ListasSeo {
  categorias: string[] | null;
  series: string[] | null;
}

export interface PoliticaSeo {
  indexar: boolean;
  /** Ruta relativa; Next la vuelve absoluta con el metadataBase del layout raíz. */
  canonical: string | null;
}

const NO_INDEXAR: PoliticaSeo = { indexar: false, canonical: null };

/**
 * Indexación del catálogo (Sección 6 §2.5). Depende SOLO de los filtros y de
 * si el slug existe y está activo; nunca del conteo ni del éxito de la RPC.
 * Indexables: /catalogo, ?categoria=X, ?franquicia=Y y ?preventa=1, solos y con
 * el orden por omisión, también en la página N (con su propio canonical).
 */
export function politicaSeo(f: Filtros, listas: ListasSeo): PoliticaSeo {
  const dimensiones = DIMENSIONES.filter((d) => f[d]).length;
  if (f.q || f.tipo === "existencia" || f.fabricante || f.orden || dimensiones > 1) return NO_INDEXAR;
  if (f.tipo === "preventa" && dimensiones > 0) return NO_INDEXAR;
  if (f.categoria && listas.categorias && !listas.categorias.includes(f.categoria)) return NO_INDEXAR;
  if (f.franquicia && listas.series && !listas.series.includes(f.franquicia)) return NO_INDEXAR;
  return { indexar: true, canonical: serializarFiltros(f) };
}

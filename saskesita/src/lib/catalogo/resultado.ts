import type { Dimension } from "@/lib/catalogo/filtros";

/**
 * Forma de buscar_catalogo (Sección 6 §1.4) y su lector tolerante, al estilo
 * de `leerAtributos`: nunca lanza. Un renglón mal formado se descarta y un
 * valor raro toma el valor por omisión.
 */

export type Modo = "estricta" | "parecida" | "parcial" | "exacta";
export type MotivoNoComprable = "agotado" | "preventa_cerrada" | "cupo_lleno";

export interface EtiquetaItem {
  nombre: string;
  slug: string;
}

export interface ItemCatalogo {
  id: string;
  slug: string;
  nombre: string;
  imagen: string | null;
  /** Segunda foto (la tarjeta de la fase 4 la muestra al pasar el cursor). */
  imagen2: string | null;
  precioDesde: number;
  esPreventa: boolean;
  anticipoPct: number | null;
  /** Monto mínimo para apartar (preventas): «Apártala con $X». */
  anticipoDesde: number | null;
  stock: number;
  /** Anexo A.4: false = no se puede comprar (se lista marcado y al final). */
  comprable: boolean;
  motivoNoComprable: MotivoNoComprable | null;
  /** YYYY-MM-DD (fecha sin hora). */
  llegada: string | null;
  categoria: (EtiquetaItem & { icono: string | null }) | null;
  /** slug null = la marca heredada (sin fabricante en la tabla). */
  fabricante: { nombre: string; slug: string | null } | null;
  franquicia: EtiquetaItem | null;
  /** M3: cierre de la preventa (ISO) y lugares que quedan (null = sin cupo). */
  cierreEn: string | null;
  lugaresRestantes: number | null;
}

export interface Faceta {
  slug: string;
  nombre: string;
  n: number;
}

export interface FacetaSerie extends Faceta {
  imagen: string | null;
  enPortada: boolean;
  orden: number;
}

export interface Sugerencia extends Faceta {
  tipo: Dimension;
}

export interface ResultadoCatalogo {
  total: number;
  pagina: number;
  porPagina: number;
  orden: string;
  modo: Modo | null;
  contexto: {
    categoria: (EtiquetaItem & { icono: string | null }) | null;
    franquicia: EtiquetaItem | null;
    fabricante: EtiquetaItem | null;
  };
  items: ItemCatalogo[];
  facetas: { categorias: Faceta[]; franquicias: FacetaSerie[]; fabricantes: Faceta[] } | null;
  sugerencias: Sugerencia[];
}

export const RESULTADO_VACIO: ResultadoCatalogo = {
  total: 0,
  pagina: 1,
  porPagina: 24,
  orden: "nuevos",
  modo: null,
  contexto: { categoria: null, franquicia: null, fabricante: null },
  items: [],
  facetas: null,
  sugerencias: [],
};

type Obj = Record<string, unknown>;

const MODOS: readonly Modo[] = ["estricta", "parecida", "parcial", "exacta"];
const MOTIVOS: readonly MotivoNoComprable[] = ["agotado", "preventa_cerrada", "cupo_lleno"];
const TIPOS: readonly Dimension[] = ["categoria", "franquicia", "fabricante"];

function obj(v: unknown): Obj | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null;
}

function txt(v: unknown): string | null {
  return typeof v === "string" && v !== "" ? v : null;
}

/** numeric de Postgres puede llegar como número o como texto. */
function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

function lista(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function conValor<T>(xs: (T | null)[]): T[] {
  return xs.filter((x): x is T => x !== null);
}

function etiqueta(v: unknown): EtiquetaItem | null {
  const o = obj(v);
  const nombre = txt(o?.nombre);
  const slug = txt(o?.slug);
  return nombre && slug ? { nombre, slug } : null;
}

function categoria(v: unknown): (EtiquetaItem & { icono: string | null }) | null {
  const e = etiqueta(v);
  return e ? { ...e, icono: txt(obj(v)?.icono) } : null;
}

function faceta(v: unknown): Faceta | null {
  const e = etiqueta(v);
  const n = num(obj(v)?.n);
  return e && n !== null && n > 0 ? { ...e, n } : null;
}

function item(v: unknown): ItemCatalogo | null {
  const o = obj(v);
  const id = txt(o?.id);
  const slug = txt(o?.slug);
  const nombre = txt(o?.nombre);
  if (!o || !id || !slug || !nombre) return null;
  const comprable = o.comprable !== false;
  const motivo = MOTIVOS.find((m) => m === o.motivo_no_comprable) ?? "agotado";
  const fabricante = obj(o.fabricante);
  const nombreFabricante = txt(fabricante?.nombre);
  return {
    id,
    slug,
    nombre,
    imagen: txt(o.imagen),
    imagen2: txt(o.imagen2),
    precioDesde: num(o.precio_desde) ?? 0,
    esPreventa: o.es_preventa === true,
    anticipoPct: num(o.anticipo_pct),
    anticipoDesde: num(o.anticipo_desde),
    stock: Math.max(0, num(o.stock) ?? 0),
    comprable,
    motivoNoComprable: comprable ? null : motivo,
    llegada: txt(o.llegada),
    categoria: categoria(o.categoria),
    fabricante: nombreFabricante ? { nombre: nombreFabricante, slug: txt(fabricante?.slug) } : null,
    franquicia: etiqueta(o.franquicia),
    cierreEn: txt(o.cierre_en),
    lugaresRestantes: num(o.lugares_restantes),
  };
}

function serie(v: unknown): FacetaSerie | null {
  const f = faceta(v);
  const o = obj(v);
  return f ? { ...f, imagen: txt(o?.imagen), enPortada: o?.en_portada === true, orden: num(o?.orden) ?? 0 } : null;
}

function sugerencia(v: unknown): Sugerencia | null {
  const f = faceta(v);
  const tipo = TIPOS.find((t) => t === obj(v)?.tipo);
  return f && tipo ? { tipo, ...f } : null;
}

export function leerResultadoCatalogo(raw: unknown): ResultadoCatalogo {
  const o = obj(raw);
  if (!o) return RESULTADO_VACIO;
  const contexto = obj(o.contexto);
  const facetas = obj(o.facetas);
  return {
    total: Math.max(0, num(o.total) ?? 0),
    pagina: num(o.pagina) ?? 1,
    porPagina: num(o.por_pagina) ?? 24,
    orden: txt(o.orden) ?? "nuevos",
    modo: MODOS.find((m) => m === o.modo) ?? null,
    contexto: {
      categoria: categoria(contexto?.categoria),
      franquicia: etiqueta(contexto?.franquicia),
      fabricante: etiqueta(contexto?.fabricante),
    },
    items: conValor(lista(o.items).map(item)),
    facetas: facetas
      ? {
          categorias: conValor(lista(facetas.categorias).map(faceta)),
          franquicias: conValor(lista(facetas.franquicias).map(serie)),
          fabricantes: conValor(lista(facetas.fabricantes).map(faceta)),
        }
      : null,
    sugerencias: conValor(lista(o.sugerencias).map(sugerencia)),
  };
}

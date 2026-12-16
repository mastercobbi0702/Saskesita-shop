/**
 * Contrato de URL de /catalogo (Sección 6 §2.1). Módulo puro: lo usan la
 * página, la metadata, la capa de datos y los enlaces. La misma serialización
 * canónica sirve para enlaces, chips, pestañas, canonical y clave de caché.
 */

export type Pestana = "todo" | "existencia" | "preventa";
export type Orden =
  | "relevancia"
  | "nuevos"
  | "precio_asc"
  | "precio_desc"
  | "llegada"
  | "ultimas"
  | "cierre";
export type Dimension = "categoria" | "franquicia" | "fabricante";

export interface Filtros {
  /** Texto limpio, sin comillas. "" = sin búsqueda. */
  q: string;
  /** La q llegó entre comillas: frase exacta. */
  exacto: boolean;
  tipo: Pestana;
  categoria: string | null;
  franquicia: string | null;
  fabricante: string | null;
  /** null = el orden por omisión de la vista (nunca viaja en la URL). */
  orden: Orden | null;
  /** 1..500 */
  pagina: number;
}

export const FILTROS_VACIOS: Filtros = {
  q: "",
  exacto: false,
  tipo: "todo",
  categoria: null,
  franquicia: null,
  fabricante: null,
  orden: null,
  pagina: 1,
};

export const DIMENSIONES: readonly Dimension[] = ["categoria", "franquicia", "fabricante"];

/** Productos por página del catálogo (spec §1.4). */
export const POR_PAGINA = 24;

type Parametros = Record<string, string | string[] | undefined>;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function primero(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function slugValido(v: string | string[] | undefined): string | null {
  const s = primero(v);
  return s && s.length <= 80 && SLUG.test(s) ? s : null;
}

/**
 * q limpia: NFC, espacios colapsados, sin caracteres de control y hasta 80
 * caracteres sin partir emojis. Entre comillas («"…"» o «“…”») es exacta.
 */
export function limpiarQ(v: string | string[] | undefined): { q: string; exacto: boolean } {
  const texto = (primero(v) ?? "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    // quitar U+0000–U+001F y U+007F es la regla (§2.1)
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim();
  const q = Array.from(texto).slice(0, 80).join("").trim();
  const comillas = /^["“](.*)["”]$/.exec(q);
  if (!comillas) return { q, exacto: false };
  const interior = comillas[1].trim();
  return { q: interior, exacto: interior !== "" };
}

const ETIQUETAS: Record<Orden, string> = {
  relevancia: "Más relevantes",
  nuevos: "Más recientes",
  precio_asc: "Precio: menor a mayor",
  precio_desc: "Precio: mayor a menor",
  llegada: "Llega antes",
  ultimas: "Últimas piezas",
  cierre: "Cierra pronto",
};

/** Órdenes que se ofrecen en la vista (spec §2.1). «ultimas» solo lo usa la portada. */
export function ordenesDisponibles(
  tipo: Pestana,
  hayQ: boolean,
): { clave: Orden; etiqueta: string }[] {
  const claves: Orden[] = [];
  if (hayQ) claves.push("relevancia");
  claves.push("nuevos", "precio_asc", "precio_desc");
  // «Cierra pronto» (M3) solo tiene sentido en Preventas.
  if (tipo === "preventa") claves.push("llegada", "cierre");
  return claves.map((clave) => ({ clave, etiqueta: ETIQUETAS[clave] }));
}

export function ordenPorOmision(tipo: Pestana, hayQ: boolean): Orden {
  return hayQ ? "relevancia" : tipo === "preventa" ? "llegada" : "nuevos";
}

export function ordenEfectivo(f: Filtros): Orden {
  return f.orden ?? ordenPorOmision(f.tipo, f.q !== "");
}

/** Un orden que no aplica en la vista, o que es el de omisión, queda en null. */
function normalizarOrden(orden: Orden | null, tipo: Pestana, hayQ: boolean): Orden | null {
  if (!orden || orden === ordenPorOmision(tipo, hayQ)) return null;
  return ordenesDisponibles(tipo, hayQ).some((o) => o.clave === orden) ? orden : null;
}

export function parsearFiltros(sp: Parametros): Filtros {
  const { q, exacto } = limpiarQ(sp.q);
  const tipo: Pestana =
    primero(sp.preventa) === "1"
      ? "preventa"
      : primero(sp.disponibles) === "1"
        ? "existencia"
        : "todo";
  const p = primero(sp.pagina);
  return {
    q,
    exacto,
    tipo,
    categoria: slugValido(sp.categoria),
    franquicia: slugValido(sp.franquicia),
    fabricante: slugValido(sp.fabricante),
    orden: normalizarOrden((primero(sp.orden) ?? null) as Orden | null, tipo, q !== ""),
    pagina: p && /^\d{1,3}$/.test(p) ? Math.min(Math.max(Number(p), 1), 500) : 1,
  };
}

/**
 * URL canónica: claves en orden fijo (q, preventa|disponibles, categoria,
 * franquicia, fabricante, orden, pagina) y sin valores por omisión. Cualquier
 * cambio que no sea la página vuelve a la página 1.
 */
export function serializarFiltros(f: Filtros, cambios: Partial<Filtros> = {}): string {
  const n: Filtros = { ...f, ...cambios };
  if (Object.keys(cambios).length > 0 && !("pagina" in cambios)) n.pagina = 1;
  if (!n.q) n.exacto = false;
  n.orden = normalizarOrden(n.orden, n.tipo, n.q !== "");
  const sp = new URLSearchParams();
  if (n.q) sp.set("q", n.exacto ? `"${n.q}"` : n.q);
  if (n.tipo === "preventa") sp.set("preventa", "1");
  else if (n.tipo === "existencia") sp.set("disponibles", "1");
  for (const d of DIMENSIONES) {
    const v = n[d];
    if (v) sp.set(d, v);
  }
  if (n.orden) sp.set("orden", n.orden);
  if (n.pagina > 1) sp.set("pagina", String(n.pagina));
  const qs = sp.toString();
  return qs ? `/catalogo?${qs}` : "/catalogo";
}

export function conDimension(d: Dimension, valor: string | null): Partial<Filtros> {
  return d === "categoria"
    ? { categoria: valor }
    : d === "franquicia"
      ? { franquicia: valor }
      : { fabricante: valor };
}

/** Cuántas dimensiones (categoría, serie, fabricante) hay elegidas. */
export function contarFiltros(f: Filtros): number {
  return DIMENSIONES.filter((d) => f[d]).length;
}

export interface Chip {
  clave: "q" | Dimension;
  etiqueta: string;
  href: string;
}

/** Un chip por la búsqueda y por cada dimensión; su enlace la quita. */
export function chipsActivos(
  f: Filtros,
  nombres: Partial<Record<Dimension, string | null | undefined>> = {},
): Chip[] {
  const chips: Chip[] = [];
  if (f.q) {
    chips.push({ clave: "q", etiqueta: `«${f.q}»`, href: serializarFiltros(f, { q: "", exacto: false }) });
  }
  for (const d of DIMENSIONES) {
    const v = f[d];
    if (v) chips.push({ clave: d, etiqueta: nombres[d] ?? v, href: serializarFiltros(f, conDimension(d, null)) });
  }
  return chips;
}

export interface ExtrasRpc {
  porPagina?: number;
  facetas?: boolean;
  /** Pisa el orden de los filtros (la portada usa «ultimas» y «cierre»). */
  orden?: Orden;
  stockMax?: number;
  destacado?: boolean;
  excluirId?: string;
  cierreDias?: number;
}

/** Payload de buscar_catalogo con las claves en orden fijo: también es la clave de caché. */
export function aRpc(
  f: Filtros,
  extras: ExtrasRpc = {},
  incluirAgotados = true,
): Record<string, unknown> {
  const p: Record<string, unknown> = {};
  if (f.q) p.q = f.q;
  if (f.q && f.exacto) p.exacto = true;
  if (f.tipo !== "todo") p.tipo = f.tipo;
  for (const d of DIMENSIONES) {
    const v = f[d];
    if (v) p[d] = v;
  }
  const orden = extras.orden ?? f.orden;
  if (orden) p.orden = orden;
  if (extras.stockMax) p.stock_max = extras.stockMax;
  if (extras.destacado) p.destacado = true;
  if (extras.excluirId) p.excluir_id = extras.excluirId;
  if (extras.cierreDias) p.cierre_dias = extras.cierreDias;
  if (f.pagina > 1) p.pagina = f.pagina;
  p.por_pagina = extras.porPagina ?? POR_PAGINA;
  if (extras.facetas) p.facetas = true;
  if (!incluirAgotados) p.incluir_agotados = false;
  return p;
}

/** Números de la paginación: todas hasta 7; si no, primera, vecinas y última (null = «…»). */
export function paginasVisibles(actual: number, total: number): (number | null)[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const paginas = [...new Set([1, actual - 1, actual, actual + 1, total])]
    .filter((p) => p >= 1 && p <= total)
    .sort((a, b) => a - b);
  const salida: (number | null)[] = [];
  paginas.forEach((p, i) => {
    if (i > 0 && p - paginas[i - 1] > 1) salida.push(null);
    salida.push(p);
  });
  return salida;
}

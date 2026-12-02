/**
 * Series y fabricantes (Sección 6 §2.9): tipos, textos y validación PURA,
 * compartidos por el gestor del panel (cliente) y sus Server Actions. En la
 * base las series son `franquicias`; en la interfaz se llaman «Series».
 */

export type TipoEtiqueta = "fabricantes" | "franquicias";

/** Datos del formulario del gestor. Los de serie se ignoran en fabricantes. */
export interface EtiquetaInput {
  nombre: string;
  /** Vacío → se genera del nombre. */
  slug: string;
  /** «Otros nombres», separados por coma. */
  alias: string;
  activo: boolean;
  enPortada: boolean;
  orden: number;
  /** URL https:// opcional. */
  imagen: string;
}

export const NOMBRE_TIPO = {
  fabricantes: {
    plural: "Fabricantes",
    uno: "un fabricante",
    el: "el fabricante",
    nuevo: "Nuevo fabricante",
    editar: "Editar fabricante",
    crear: "Crear fabricante",
    vacio: "Aún no hay fabricantes.",
  },
  franquicias: {
    plural: "Series",
    uno: "una serie",
    el: "la serie",
    nuevo: "Nueva serie",
    editar: "Editar serie",
    crear: "Crear serie",
    vacio: "Aún no hay series.",
  },
} as const;

const SLUG_VALIDO = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** Slug: minúsculas sin acentos, separadores → guiones, hasta 80 caracteres. */
export function generarSlug(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
}

/** «Otros nombres»: recortados (80 máx.), sin vacíos ni repetidos sin distinguir mayúsculas. */
export function parsearAlias(texto: string): string[] {
  const vistos = new Set<string>();
  const alias: string[] = [];
  for (const crudo of texto.split(",")) {
    const a = crudo.trim().slice(0, 80);
    const k = a.toLowerCase();
    if (!a || vistos.has(k)) continue;
    vistos.add(k);
    alias.push(a);
  }
  return alias;
}

/** Valida y convierte el formulario en la fila de la tabla (snake_case). */
export function prepararEtiqueta(
  tipo: TipoEtiqueta,
  datos: EtiquetaInput,
): { ok: true; valor: Record<string, unknown> } | { ok: false; error: string } {
  const nombre = datos.nombre.trim().slice(0, 80);
  if (!nombre) return { ok: false, error: "El nombre es obligatorio." };
  const slug = generarSlug(datos.slug.trim() || nombre);
  if (!SLUG_VALIDO.test(slug)) {
    return {
      ok: false,
      error: "Escribe un slug con letras sin acentos, números y guiones (ej. bandai).",
    };
  }
  const alias = parsearAlias(datos.alias);
  if (alias.length > 10) return { ok: false, error: "Máximo 10 otros nombres." };
  if (tipo === "fabricantes") return { ok: true, valor: { nombre, slug, alias } };

  const imagen = datos.imagen.trim();
  if (imagen && !/^https:\/\/\S+$/.test(imagen)) {
    return {
      ok: false,
      error: "La imagen debe ser una dirección que empiece con https://.",
    };
  }
  return {
    ok: true,
    valor: {
      nombre,
      slug,
      alias,
      activo: !!datos.activo,
      en_portada: !!datos.enPortada,
      orden: Number.isFinite(datos.orden) ? Math.trunc(datos.orden) : 0,
      imagen: imagen || null,
    },
  };
}

/**
 * Catálogo de los documentos legales editables desde el panel.
 *
 * Cada documento vive en la tabla `configuracion` bajo su clave `legal_*` con
 * la forma `{ contenido: string }` (mini-formato de `formato.ts`). Si la clave
 * no existe, la página pública muestra su texto oficial hardcodeado (fallback),
 * por lo que NO hace falta migración ni sembrado.
 *
 * Módulo puro (sin imports de servidor): lo comparten las Server Actions, la
 * lectura pública y los editores del panel.
 */

export const DOCUMENTOS_LEGALES = [
  {
    clave: "legal_terminos",
    titulo: "Términos y Condiciones",
    rutaPublica: "/legal/terminos",
  },
  {
    clave: "legal_aviso_privacidad",
    titulo: "Aviso de Privacidad",
    rutaPublica: "/legal/aviso-privacidad",
  },
  {
    clave: "legal_devoluciones",
    titulo: "Devoluciones y Garantía",
    rutaPublica: "/legal/devoluciones",
  },
] as const;

/** Claves válidas de documentos legales en `configuracion`. */
export type ClaveLegal = (typeof DOCUMENTOS_LEGALES)[number]["clave"];

export const CLAVES_LEGALES: readonly ClaveLegal[] = DOCUMENTOS_LEGALES.map(
  (d) => d.clave,
);

/** Lee `{ contenido }` del jsonb de forma tolerante (unknown → string). */
export function leerContenidoLegal(valor: unknown): string {
  if (typeof valor === "object" && valor !== null && !Array.isArray(valor)) {
    const contenido = (valor as Record<string, unknown>).contenido;
    if (typeof contenido === "string") return contenido;
  }
  return "";
}

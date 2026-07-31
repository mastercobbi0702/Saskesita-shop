/**
 * Utilidades de paginación compartidas por los listados (cuenta y panel).
 */

/**
 * Normaliza el número de página a un entero >= 0. Robusto ante NaN: un
 * `?pagina=abc` produce `Number("abc") = NaN`, y `Math.max(0, NaN) = NaN`, que
 * al llegar a `.range(NaN, …)` hace que PostgREST falle y el listado caiga a
 * vacío en vez de mostrar la primera página. Con esto, cualquier entrada basura
 * se trata como página 0.
 */
export function paginaSegura(pagina: number): number {
  return Number.isFinite(pagina) ? Math.max(0, Math.trunc(pagina)) : 0;
}

/** Utilidades de formato sin dependencias de servidor (seguras en cliente). */

/** Formatea un número como precio mexicano: 1,234.00 (sin símbolo). */
export function formatearPrecio(n: number): string {
  return new Intl.NumberFormat("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

/** Igual que `formatearPrecio` pero con el símbolo `$` adelante. */
export function pesos(n: number): string {
  return `$${formatearPrecio(n)}`;
}

/**
 * B4-bis T17: cierra con un punto un texto del panel que llega a la clienta (la explicación de una
 * reclamación, el motivo de un descuento por daño). Si ya termina en «?», «!», «…» o «...», no le
 * agrega otro signo; los puntos y espacios sueltos del final se quitan.
 * B4-bis T18b: se quitan ANTES de mirar el signo de cierre («¿Así llegó?.» → «¿Así llegó?»).
 */
export function cerrarFrase(texto: string): string {
  const t = texto.trim();
  if (/\.\.\.$/.test(t)) return t;
  const sin = t.replace(/[.\s]+$/, "");
  if (!sin) return "";
  return /[?!…]$/.test(sin) ? sin : `${sin}.`;
}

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

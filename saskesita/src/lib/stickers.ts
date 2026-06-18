/**
 * Stickers de la mascota Saskesita (archivos en `/public/stickers`).
 * Se usan de forma rotativa para que cada transacción muestre uno distinto y
 * la tienda parezca tener variedad, sin repetir siempre el mismo.
 */
export const STICKERS: readonly string[] = Array.from(
  { length: 10 },
  (_, i) => `/stickers/saskesita-${String(i + 1).padStart(2, "0")}.png`,
);

/**
 * Elige un sticker de forma **rotativa y estable** a partir de una clave
 * (normalmente el número de pedido). El mismo pedido siempre muestra el mismo
 * sticker (no cambia al recargar), pero pedidos distintos van turnándose entre
 * los 10. Si la clave trae dígitos (p.ej. "SK-01007"), rota de forma
 * secuencial; si no, usa un hash estable.
 */
export function stickerPorClave(
  clave: string | number | null | undefined,
): string {
  const texto = String(clave ?? "");
  const digitos = texto.replace(/\D/g, "");

  let n: number;
  if (digitos) {
    // Toma los últimos dígitos para evitar desbordes y rotar secuencialmente.
    n = Number.parseInt(digitos.slice(-7), 10);
  } else {
    n = 0;
    for (let i = 0; i < texto.length; i++) {
      n = (n * 31 + texto.charCodeAt(i)) >>> 0;
    }
  }

  return STICKERS[n % STICKERS.length];
}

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

/** Momentos con significado (Sección 3 §5). Cada uno tiene su pose fija. */
export const MOMENTOS_MASCOTA = [
  "saluda",
  "se_asoma",
  "leyendo",
  "emocionada",
  "anotando",
  "telefono",
  "trabajando",
  "celebrando",
  "letrero",
  "triste",
] as const;
export type MomentoMascota = (typeof MOMENTOS_MASCOTA)[number];

const POSE_POR_MOMENTO: Record<MomentoMascota, string> = {
  saluda: "09",
  se_asoma: "03",
  leyendo: "10",
  emocionada: "04",
  anotando: "01",
  telefono: "07",
  trabajando: "08",
  celebrando: "05",
  letrero: "06",
  triste: "02",
};

/** Versión de los archivos de /public/adornos (caché inmutable: cambia la URL, no el archivo). */
export const VERSION_ADORNOS = "v1";

/**
 * Pose de la mascota para un momento (portada, carrito vacío, pago verificado…).
 * Reemplaza la rotación de `stickerPorClave` donde el momento tiene significado;
 * el ticket sigue rotando.
 */
export function stickerPorMomento(momento: MomentoMascota): string {
  return `/adornos/mascota/saskesita-${POSE_POR_MOMENTO[momento]}.${VERSION_ADORNOS}.avif`;
}

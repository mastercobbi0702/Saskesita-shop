/**
 * Reducir fotos en el navegador (diseño 8). Sale de `SubirComprobante.tsx`, que la importa de aquí.
 * - Sin opciones (el comprobante): como siempre. Reduce si pasa de 2000 px, en su mismo tipo, y se queda
 *   con la más chica; si el navegador no puede leerla, la deja igual.
 * - Con `{ siempre: true }` (el chat): siempre la vuelve a dibujar, con lado máximo de 2000 px, sobre fondo
 *   blanco, y la guarda en JPEG 0.85. Al volver a dibujarla pierde sus metadatos (EXIF y GPS). `null` si el
 *   navegador no la puede abrir (HEIC) o codificar en JPEG.
 */
export const LADO_MAXIMO = 2000;

/** El comprobante, como hoy: reduce si pasa de 2000 px y se queda con la más chica; si no puede leerla, la deja igual. */
export function reducir(archivo: File): Promise<Blob>;
/** El chat: siempre la vuelve a dibujar (lado máximo 2000 px) y la guarda en JPEG 0.85, sin metadatos. */
export function reducir(archivo: File, opciones: { siempre: true }): Promise<Blob | null>;
export async function reducir(archivo: File, opciones?: { siempre: true }): Promise<Blob | null> {
  if (opciones?.siempre) return redibujar(archivo);
  if (!archivo.type.startsWith("image/")) return archivo;
  const imagen = await createImageBitmap(archivo).catch(() => null);
  if (!imagen) return archivo;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  if (escala === 1) return archivo;
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(imagen.width * escala);
  lienzo.height = Math.round(imagen.height * escala);
  lienzo.getContext("2d")?.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  // Si el navegador no codifica ese tipo (p. ej. WEBP en Safari), toBlob da PNG.
  const reducido = await new Promise<Blob | null>((r) => lienzo.toBlob(r, archivo.type, 0.85));
  return reducido && reducido.size < archivo.size ? reducido : archivo;
}

async function redibujar(archivo: File): Promise<Blob | null> {
  const imagen = await createImageBitmap(archivo, { imageOrientation: "from-image" }).catch(() => null);
  if (!imagen) return null;
  const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  const pincel = lienzo.getContext("2d");
  if (!pincel) {
    imagen.close();
    return null;
  }
  // JPEG no tiene transparencia: sin fondo, lo transparente de un PNG saldría negro.
  pincel.fillStyle = "#ffffff";
  pincel.fillRect(0, 0, lienzo.width, lienzo.height);
  pincel.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  imagen.close();
  const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, "image/jpeg", 0.85));
  return blob && blob.type === "image/jpeg" ? blob : null;
}

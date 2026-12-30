/**
 * Tipos de archivo que acepta un comprobante y su firma de bytes (spec §5).
 * Puro: lo usan el navegador (`SubirComprobante`) y el servidor
 * (`confirmarSubidaAction`). Las extensiones son las de la ruta que arma la BD.
 */
export const EXTENSION_POR_MIME = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;

export type MimeComprobante = keyof typeof EXTENSION_POR_MIME;

export const MIME_POR_EXTENSION: Record<string, MimeComprobante> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  pdf: "application/pdf",
};

/** 5 MB, igual que el bucket `comprobantes`. */
export const TAMANO_MAXIMO = 5 * 1024 * 1024;

export function esMimeComprobante(m: string): m is MimeComprobante {
  return Object.hasOwn(EXTENSION_POR_MIME, m);
}

/** ¿Los primeros bytes son los del tipo dicho? */
export function firmaCoincide(b: Uint8Array, mime: MimeComprobante): boolean {
  const iguales = (desde: number, esperado: readonly number[]) =>
    esperado.every((x, i) => b[desde + i] === x);
  const ascii = (texto: string) => [...texto].map((c) => c.charCodeAt(0));
  switch (mime) {
    case "application/pdf":
      return iguales(0, ascii("%PDF"));
    case "image/png":
      return iguales(0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    case "image/jpeg":
      return iguales(0, [0xff, 0xd8, 0xff]);
    case "image/webp":
      return iguales(0, ascii("RIFF")) && iguales(8, ascii("WEBP"));
  }
}

/** Lo que acepta una foto del chat: las imágenes del comprobante, sin PDF (diseño 8). */
export type MimeFotoChat = Exclude<MimeComprobante, "application/pdf">;

export function esMimeFotoChat(m: string): m is MimeFotoChat {
  return m !== "application/pdf" && esMimeComprobante(m);
}

/**
 * Ayudantes de imágenes para las pruebas (B3 T14).
 *
 * - `dimensionesJpeg(bytes)`: ancho y alto de un JPEG, leídos de su marcador
 *   SOF0 (línea base) o SOF2 (progresivo), sin decodificar la imagen.
 */

const SOF = new Set([0xc0, 0xc2]);
// Marcadores sin longitud: TEM, RST0–RST7, SOI y EOI.
const SIN_LONGITUD = new Set([0x01, 0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9]);

export function dimensionesJpeg(bytes: Uint8Array): { ancho: number; alto: number } {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("dimensionesJpeg: no es un JPEG");
  const lee16 = (i: number) => (bytes[i] << 8) | bytes[i + 1];
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) throw new Error(`dimensionesJpeg: marcador esperado en ${i}`);
    const marcador = bytes[i + 1];
    if (marcador === 0xff) {
      i += 1; // relleno entre marcadores
      continue;
    }
    if (SIN_LONGITUD.has(marcador)) {
      i += 2;
      continue;
    }
    if (SOF.has(marcador)) return { alto: lee16(i + 5), ancho: lee16(i + 7) };
    i += 2 + lee16(i + 2);
  }
  throw new Error("dimensionesJpeg: sin marcador SOF0 ni SOF2");
}

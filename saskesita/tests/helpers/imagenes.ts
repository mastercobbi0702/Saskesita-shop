/**
 * Ayudantes de imágenes para las pruebas (B3 T14; P3·T9 del chat).
 *
 * - `dimensionesJpeg(bytes)`: ancho y alto de un JPEG, leídos de su marcador
 *   SOF0 (línea base) o SOF2 (progresivo), sin decodificar la imagen.
 * - `imagenDeRuido(page, …)`: una foto de ruido hecha con canvas en la página.
 * - `conExifGps(jpeg)`: el mismo JPEG con un APP1 «Exif» con coordenadas GPS.
 * - `tieneExif(bytes)`: si el JPEG trae un APP1 «Exif».
 * - `tieneGps(bytes)`: si el JPEG trae un APP1 «Exif» con el puntero al IFD de GPS (0x8825).
 */
import type { Page } from "@playwright/test";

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

/**
 * Movida tal cual de tests/subida-celular.encendido-movil.spec.ts (que ahora la importa de aquí).
 * Una imagen de ruido gris hecha con canvas en la página: el ruido no se comprime, así que pesa como una
 * foto real del carrete. Los bytes pasan a Node en base64.
 */
export async function imagenDeRuido(page: Page, ancho: number, alto: number, mime: string, calidad: number) {
  const base64 = await page.evaluate(
    async ([w, h, tipo, q]) => {
      const lienzo = document.createElement("canvas");
      lienzo.width = w;
      lienzo.height = h;
      const ctx = lienzo.getContext("2d")!;
      const img = ctx.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, tipo, q));
      const bytes = new Uint8Array(await blob!.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    [ancho, alto, mime, calidad] as const,
  );
  return Buffer.from(base64, "base64");
}

/** Una entrada de IFD de TIFF (big endian): etiqueta, tipo, cuenta y valor (o desplazamiento). */
function entradaIfd(b: Buffer, en: number, etiqueta: number, tipo: number, cuenta: number, valor: number) {
  b.writeUInt16BE(etiqueta, en);
  b.writeUInt16BE(tipo, en + 2);
  b.writeUInt32BE(cuenta, en + 4);
  b.writeUInt32BE(valor, en + 8);
}

/**
 * El mismo JPEG con un APP1 «Exif» justo después de SOI. El TIFF (128 bytes, big endian) lleva un IFD0 con
 * una sola entrada, el puntero al IFD de GPS (0x8825), y el IFD de GPS con la latitud 16° 51' N y la
 * longitud 99° 53' W (Acapulco).
 */
export function conExifGps(jpeg: Buffer): Buffer {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("conExifGps: no es un JPEG");
  const tiff = Buffer.alloc(128);
  tiff.write("MM", 0, "latin1");
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  // IFD0 (en 8): una entrada y el fin de la cadena de IFD.
  tiff.writeUInt16BE(1, 8);
  entradaIfd(tiff, 10, 0x8825, 4, 1, 26);
  tiff.writeUInt32BE(0, 22);
  // IFD de GPS (en 26): cuatro entradas y el fin.
  tiff.writeUInt16BE(4, 26);
  entradaIfd(tiff, 28, 0x0001, 2, 2, 0);
  tiff.write("N\0", 36, "latin1");
  entradaIfd(tiff, 40, 0x0002, 5, 3, 80);
  entradaIfd(tiff, 52, 0x0003, 2, 2, 0);
  tiff.write("W\0", 60, "latin1");
  entradaIfd(tiff, 64, 0x0004, 5, 3, 104);
  tiff.writeUInt32BE(0, 76);
  // Los racionales: grados, minutos y segundos.
  [16, 1, 51, 1, 0, 1].forEach((v, i) => tiff.writeUInt32BE(v, 80 + i * 4));
  [99, 1, 53, 1, 0, 1].forEach((v, i) => tiff.writeUInt32BE(v, 104 + i * 4));
  const cuerpo = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const cabeza = Buffer.from([0xff, 0xe1, 0, 0]);
  cabeza.writeUInt16BE(cuerpo.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), cabeza, cuerpo, jpeg.subarray(2)]);
}

const EXIF = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00];

/**
 * Los segmentos con longitud de un JPEG, desde después de SOI hasta que empieza la imagen (SOS) o termina (EOI).
 * Salta el relleno 0xFF y los marcadores sin longitud; para con un byte que no es 0xFF.
 */
function* segmentos(bytes: Uint8Array): Generator<{ marcador: number; inicio: number; largo: number }> {
  let i = 2;
  while (i + 3 < bytes.length) {
    if (bytes[i] !== 0xff) return;
    const marcador = bytes[i + 1];
    if (marcador === 0xff) {
      i += 1; // relleno entre marcadores
      continue;
    }
    if (marcador === 0xda || marcador === 0xd9) return; // empieza la imagen (o termina): ya no hay metadatos
    if (SIN_LONGITUD.has(marcador)) {
      i += 2;
      continue;
    }
    const largo = (bytes[i + 2] << 8) | bytes[i + 3];
    yield { marcador, inicio: i, largo };
    i += 2 + largo;
  }
}

/** Si el segmento que empieza en `inicio` es un APP1 «Exif». */
function esExif(bytes: Uint8Array, marcador: number, inicio: number): boolean {
  return marcador === 0xe1 && EXIF.every((b, k) => bytes[inicio + 4 + k] === b);
}

/** Si el JPEG trae un APP1 «Exif» antes de que empiece la imagen (SOS). */
export function tieneExif(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("tieneExif: no es un JPEG");
  for (const { marcador, inicio } of segmentos(bytes)) if (esExif(bytes, marcador, inicio)) return true;
  return false;
}

/**
 * Si el JPEG trae, antes de SOS, un APP1 «Exif» cuyo IFD0 lleva el puntero al IFD de GPS (0x8825). El
 * codificador JPEG de Safari (ImageIO) siempre pone su propio Exif (ColorSpace y PixelX/YDimension), sin GPS.
 */
export function tieneGps(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("tieneGps: no es un JPEG");
  for (const { marcador, inicio, largo } of segmentos(bytes)) {
    if (esExif(bytes, marcador, inicio) && ifd0ConGps(bytes.subarray(inicio + 10, inicio + 2 + largo))) return true;
  }
  return false;
}

/** Si el IFD0 de un TIFF (el APP1 «Exif» sin «Exif\0\0»), en MM o II, lleva la etiqueta 0x8825. */
function ifd0ConGps(tiff: Uint8Array): boolean {
  if (tiff.length < 8) return false;
  const mm = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!mm && !(tiff[0] === 0x49 && tiff[1] === 0x49)) return false;
  const vista = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const ifd0 = vista.getUint32(4, !mm);
  if (ifd0 + 2 > tiff.length) return false;
  const n = vista.getUint16(ifd0, !mm);
  for (let k = 0; k < n; k++) {
    const e = ifd0 + 2 + k * 12;
    if (e + 2 > tiff.length) return false;
    if (vista.getUint16(e, !mm) === 0x8825) return true;
  }
  return false;
}

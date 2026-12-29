/**
 * P3·T9 · Los ayudantes de Exif de tests/helpers/imagenes.ts: `conExifGps` agrega un APP1 «Exif» con GPS
 * a un JPEG, `tieneExif` lo encuentra y `tieneGps` distingue el GPS del Exif que pone Safari. La E2E del
 * celular los usa para comprobar que la foto del chat llega sin datos GPS (diseño 8 y 15.2-4).
 */
import { describe, expect, it } from "vitest";
import { conExifGps, dimensionesJpeg, tieneExif, tieneGps } from "../helpers/imagenes";

/** El JPEG más chico que lee dimensionesJpeg: SOI, SOF0 de 3×2 y EOI. */
const JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x02, 0x00, 0x03, 0x01, 0x01, 0x11, 0x00, 0xff, 0xd9,
]);

/** Un APP1 de XMP (no Exif) después de SOI. */
const conXmp = (jpeg: Buffer) => {
  const cuerpo = Buffer.from("http://ns.adobe.com/xap/1.0/\0<x/>", "latin1");
  const cabeza = Buffer.from([0xff, 0xe1, 0, 0]);
  cabeza.writeUInt16BE(cuerpo.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), cabeza, cuerpo, jpeg.subarray(2)]);
};

/** Un APP1 «Exif» en little endian (II) cuyo IFD0 lleva una sola etiqueta: 0x8769 (como el de Safari) u 0x8825 (GPS). */
const conExifII = (jpeg: Buffer, etiqueta: number) => {
  const tiff = Buffer.alloc(26);
  tiff.write("II", 0, "latin1");
  tiff.writeUInt16LE(42, 2);
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(etiqueta, 10);
  tiff.writeUInt16LE(4, 12);
  tiff.writeUInt32LE(1, 14);
  tiff.writeUInt32LE(0, 18);
  tiff.writeUInt32LE(0, 22);
  const cuerpo = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const cabeza = Buffer.from([0xff, 0xe1, 0, 0]);
  cabeza.writeUInt16BE(cuerpo.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), cabeza, cuerpo, jpeg.subarray(2)]);
};

describe("conExifGps y tieneExif", () => {
  it("un JPEG sin metadatos no tiene Exif", () => {
    expect(tieneExif(JPEG)).toBe(false);
  });

  it("conExifGps pone un APP1 «Exif» justo después de SOI, con el puntero al IFD de GPS", () => {
    const con = conExifGps(JPEG);
    expect([...con.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe1]);
    expect(con.subarray(6, 12).toString("latin1")).toBe("Exif\0\0");
    expect(con.length).toBe(JPEG.length + 4 + 6 + 128);
    expect(con.includes(Buffer.from([0x88, 0x25]))).toBe(true);
    expect(tieneExif(con)).toBe(true);
  });

  it("la imagen no cambia: mismas dimensiones y los mismos bytes después del APP1", () => {
    const con = conExifGps(JPEG);
    expect(dimensionesJpeg(con)).toEqual({ ancho: 3, alto: 2 });
    expect(con.subarray(con.length - (JPEG.length - 2)).equals(JPEG.subarray(2))).toBe(true);
  });

  it("un APP1 que no es Exif (XMP) no cuenta", () => {
    expect(tieneExif(conXmp(JPEG))).toBe(false);
  });

  it("lo que no es JPEG lanza", () => {
    expect(() => tieneExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toThrow("no es un JPEG");
    expect(() => conExifGps(Buffer.from("hola"))).toThrow("no es un JPEG");
  });
});

describe("tieneGps", () => {
  it("un JPEG sin metadatos no tiene GPS", () => {
    expect(tieneGps(JPEG)).toBe(false);
  });

  it("conExifGps (MM) sí tiene GPS", () => {
    expect(tieneGps(conExifGps(JPEG))).toBe(true);
  });

  it("un Exif sin GPS, como el que pone Safari, no cuenta; en II con 0x8825 sí", () => {
    expect(tieneExif(conExifII(JPEG, 0x8769))).toBe(true);
    expect(tieneGps(conExifII(JPEG, 0x8769))).toBe(false);
    expect(tieneGps(conExifII(JPEG, 0x8825))).toBe(true);
  });

  it("XMP no cuenta y lo que no es JPEG lanza", () => {
    expect(tieneGps(conXmp(JPEG))).toBe(false);
    expect(() => tieneGps(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toThrow("no es un JPEG");
  });
});

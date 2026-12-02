/** Fase 3g · firma de bytes de los comprobantes (spec §5, paso 4). */
import { describe, expect, it } from "vitest";
import {
  EXTENSION_POR_MIME, MIME_POR_EXTENSION, TAMANO_MAXIMO, esMimeComprobante, firmaCoincide,
} from "@/lib/archivos/firma-archivo";

const bytes = (...xs: (number | string)[]) =>
  new Uint8Array(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));

describe("firmaCoincide", () => {
  it("reconoce las cuatro firmas permitidas", () => {
    expect(firmaCoincide(bytes("%PDF-1.7"), "application/pdf")).toBe(true);
    expect(firmaCoincide(bytes(0x89, "PNG", 0x0d, 0x0a, 0x1a, 0x0a, 0), "image/png")).toBe(true);
    expect(firmaCoincide(bytes(0xff, 0xd8, 0xff, 0xe0), "image/jpeg")).toBe(true);
    expect(firmaCoincide(bytes("RIFF", 1, 2, 3, 4, "WEBPVP8 "), "image/webp")).toBe(true);
  });

  it("rechaza un archivo cuya firma no es la de su tipo", () => {
    expect(firmaCoincide(bytes("%PDF-1.7"), "image/png")).toBe(false);
    expect(firmaCoincide(bytes("hola, no soy imagen"), "image/jpeg")).toBe(false);
    expect(firmaCoincide(bytes("RIFF", 1, 2, 3, 4, "WAVE"), "image/webp")).toBe(false);
    expect(firmaCoincide(new Uint8Array(), "application/pdf")).toBe(false);
  });

  it("extensiones, MIME y tamaño máximo del contrato", () => {
    expect(EXTENSION_POR_MIME).toEqual({
      "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf",
    });
    expect(MIME_POR_EXTENSION.jpg).toBe("image/jpeg");
    expect(TAMANO_MAXIMO).toBe(5242880);
    expect(esMimeComprobante("image/gif")).toBe(false);
    expect(esMimeComprobante("application/pdf")).toBe(true);
  });

  it("esMimeComprobante no acepta nombres heredados del prototipo", () => {
    for (const m of ["constructor", "toString", "__proto__", "hasOwnProperty", "valueOf"]) {
      expect(esMimeComprobante(m)).toBe(false);
    }
  });
});

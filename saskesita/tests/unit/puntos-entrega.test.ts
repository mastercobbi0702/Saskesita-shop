import { describe, expect, it } from "vitest";
import {
  PUNTOS_ENTREGA_ACAPULCO,
  esPuntoEntregaValido,
} from "@/lib/constantes";

/**
 * Pruebas unitarias puras de los PUNTOS DE ENTREGA PERSONAL (T&C sección E).
 *
 * Contrato real: `esPuntoEntregaValido` acepta SOLO cadenas cuyo texto (tras
 * recortar espacios) coincide EXACTO con uno de los 4 puntos oficiales de
 * Acapulco publicados en /legal/terminos; cualquier otro valor (mayúsculas
 * distintas, nombres parciales, no-cadenas) se rechaza. El servidor usa este
 * helper para no confiar en el <select> del checkout.
 */
describe("PUNTOS_ENTREGA_ACAPULCO · lista oficial del T&C", () => {
  it("son exactamente los 4 puntos de la sección E de los términos", () => {
    expect(PUNTOS_ENTREGA_ACAPULCO).toEqual([
      "Walmart Las Palmas Diamante (Colosio)",
      "Zócalo de Acapulco",
      "Galerías Acapulco",
      "Galerías Diana",
    ]);
  });
});

describe("esPuntoEntregaValido · puntos aceptados", () => {
  it.each([...PUNTOS_ENTREGA_ACAPULCO])("acepta %j", (punto) => {
    expect(esPuntoEntregaValido(punto)).toBe(true);
  });

  it("acepta un punto válido con espacios alrededor (se recortan)", () => {
    expect(esPuntoEntregaValido("  Zócalo de Acapulco  ")).toBe(true);
  });
});

describe("esPuntoEntregaValido · valores rechazados", () => {
  it("rechaza la cadena vacía y solo espacios", () => {
    expect(esPuntoEntregaValido("")).toBe(false);
    expect(esPuntoEntregaValido("   ")).toBe(false);
  });

  it("rechaza un nombre parcial de un punto oficial", () => {
    expect(esPuntoEntregaValido("Walmart")).toBe(false);
    expect(esPuntoEntregaValido("Galerías")).toBe(false);
  });

  it("rechaza un punto con mayúsculas distintas (comparación exacta)", () => {
    expect(esPuntoEntregaValido("zócalo de acapulco")).toBe(false);
    expect(esPuntoEntregaValido("GALERÍAS DIANA")).toBe(false);
  });

  it("rechaza un punto oficial con texto extra", () => {
    expect(esPuntoEntregaValido("Zócalo de Acapulco (tarde)")).toBe(false);
  });

  it("rechaza un lugar que no está en la lista", () => {
    expect(esPuntoEntregaValido("La Isla Acapulco")).toBe(false);
  });

  it("rechaza valores que no son cadena (null, undefined, número, objeto)", () => {
    expect(esPuntoEntregaValido(null)).toBe(false);
    expect(esPuntoEntregaValido(undefined)).toBe(false);
    expect(esPuntoEntregaValido(42)).toBe(false);
    expect(esPuntoEntregaValido(["Zócalo de Acapulco"])).toBe(false);
  });
});

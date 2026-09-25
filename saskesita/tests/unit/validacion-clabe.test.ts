import { describe, expect, it } from "vitest";
import {
  digitoVerificadorClabe,
  esClabeValida,
  normalizarClabe,
} from "@/lib/validacion";

/**
 * Pruebas unitarias puras de la validación de CLABE. Importa porque de ese
 * campo depende cobrar: la clienta transfiere a lo que se guarde en el panel.
 *
 * Los valores esperados NO salen de la propia implementación (eso volvería
 * tautológica la prueba): se calcularon aparte con el algoritmo de Banxico. Y
 * no se usa la CLABE real de la tienda: no hace falta y no debe vivir en el
 * repositorio.
 */

/** Ejemplo público de la documentación de Banxico; verificador = 9. */
const VALIDA = "032180000118359719";

describe("digitoVerificadorClabe", () => {
  it("calcula el verificador del ejemplo de Banxico", () => {
    expect(digitoVerificadorClabe(VALIDA.slice(0, 17))).toBe(9);
  });

  it("devuelve 0 cuando la suma ya cae en decena (no 10)", () => {
    // 17 ceros: la suma es 0, así que el verificador es 0, no 10.
    expect(digitoVerificadorClabe("0".repeat(17))).toBe(0);
  });
});

describe("esClabeValida", () => {
  it("acepta una CLABE con el verificador correcto", () => {
    expect(esClabeValida(VALIDA)).toBe(true);
  });

  it("rechaza la CLABE ficticia del seed (su verificador no cuadra)", () => {
    // Producción nació con este valor: ni siquiera es una CLABE válida.
    expect(esClabeValida("012180001234567890")).toBe(false);
  });

  it("atrapa un solo dígito mal tecleado", () => {
    expect(esClabeValida("032181000118359719")).toBe(false);
  });

  it("atrapa dos dígitos contiguos transpuestos", () => {
    expect(esClabeValida("032180001018359719")).toBe(false);
  });

  it("rechaza longitudes distintas de 18", () => {
    expect(esClabeValida(VALIDA.slice(0, 17))).toBe(false);
    expect(esClabeValida(`${VALIDA}0`)).toBe(false);
    expect(esClabeValida("")).toBe(false);
  });

  it("rechaza cualquier carácter que no sea dígito", () => {
    expect(esClabeValida("03218000011835971a")).toBe(false);
    // Sin normalizar, los espacios también invalidan.
    expect(esClabeValida("0321 8000 0118 3597 19")).toBe(false);
  });
});

describe("normalizarClabe", () => {
  it("quita espacios y guiones, que se aceptan como separadores", () => {
    expect(normalizarClabe("032 180 00011835971 9")).toBe(VALIDA);
    expect(normalizarClabe("032-180-00011835971-9")).toBe(VALIDA);
  });

  it("una CLABE pegada con separadores queda válida tras normalizar", () => {
    expect(esClabeValida(normalizarClabe(" 0321 8000 0118 3597 19 "))).toBe(
      true,
    );
  });
});

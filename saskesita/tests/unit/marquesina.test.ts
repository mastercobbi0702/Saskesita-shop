/**
 * Fase 6 · marquesina de la portada (spec panel-hoy §5): hasta 4 avisos de texto
 * plano de 1 a 90 caracteres, con «desde» y «hasta» opcionales en hora del Centro.
 */
import { describe, expect, it } from "vitest";
import { aHoraCentro, avisosVigentes, deHoraCentro, validarPortada } from "@/lib/portada/marquesina";

const aviso = (texto: string, inicio_en: string | null = null, fin_en: string | null = null) => ({
  texto,
  inicio_en,
  fin_en,
});

describe("validarPortada", () => {
  it("normaliza los espacios y las fechas", () => {
    expect(
      validarPortada({
        marquesina: [
          aviso("  Envío   gratis\n desde $999 "),
          aviso("Preventas", "2026-12-01T15:00:00Z", "2026-12-24T06:00:00.000Z"),
        ],
      }),
    ).toEqual({
      ok: true,
      valor: {
        marquesina: [
          aviso("Envío gratis desde $999"),
          aviso("Preventas", "2026-12-01T15:00:00.000Z", "2026-12-24T06:00:00.000Z"),
        ],
      },
    });
  });

  it("una lista vacía es válida: la tienda no muestra la marquesina", () => {
    expect(validarPortada({ marquesina: [] })).toEqual({ ok: true, valor: { marquesina: [] } });
  });

  it("hasta 4 avisos de 1 a 90 caracteres", () => {
    expect(validarPortada({ marquesina: Array.from({ length: 5 }, () => aviso("Hola")) })).toEqual({
      ok: false,
      error: "La marquesina lleva hasta 4 avisos.",
    });
    expect(validarPortada({ marquesina: [aviso("   ")] })).toEqual({
      ok: false,
      error: "El aviso 1 debe tener de 1 a 90 caracteres.",
    });
    expect(validarPortada({ marquesina: [aviso("a".repeat(90))] }).ok).toBe(true);
    expect(validarPortada({ marquesina: [aviso("Hola"), aviso("a".repeat(91))] })).toEqual({
      ok: false,
      error: "El aviso 2 debe tener de 1 a 90 caracteres.",
    });
  });

  it("rechaza fechas inválidas o al revés y formas raras", () => {
    expect(validarPortada({ marquesina: [aviso("Hola", "mañana")] })).toEqual({
      ok: false,
      error: "Las fechas del aviso 1 no son válidas.",
    });
    expect(validarPortada({ marquesina: [aviso("Hola", "2026-12-02T00:00:00Z", "2026-12-01T00:00:00Z")] })).toEqual({
      ok: false,
      error: "En el aviso 1, «hasta» debe ser después de «desde».",
    });
    expect(validarPortada(null)).toEqual({ ok: false, error: "La marquesina debe ser una lista de avisos." });
    expect(validarPortada({ marquesina: "Hola" })).toEqual({ ok: false, error: "La marquesina debe ser una lista de avisos." });
  });
});

describe("avisosVigentes", () => {
  const AHORA = Date.parse("2026-12-10T18:00:00Z");

  it("deja solo los que ya empezaron y no han terminado", () => {
    const valor = {
      marquesina: [
        aviso("Siempre"),
        aviso("Ya empezó", "2026-12-10T17:00:00Z"),
        aviso("Todavía no", "2026-12-10T19:00:00Z"),
        aviso("Ya terminó", null, "2026-12-10T18:00:00Z"),
      ],
    };
    expect(avisosVigentes(valor, AHORA)).toEqual(["Siempre", "Ya empezó"]);
  });

  it("con un valor dañado no muestra nada", () => {
    expect(avisosVigentes({ marquesina: 3 }, AHORA)).toEqual([]);
  });
});

describe("hora del Centro (UTC−6)", () => {
  it("de la casilla datetime-local a un instante y de regreso", () => {
    expect(deHoraCentro("2026-12-01T09:00")).toBe("2026-12-01T15:00:00.000Z");
    expect(aHoraCentro("2026-12-01T15:00:00.000Z")).toBe("2026-12-01T09:00");
    expect(deHoraCentro("")).toBeNull();
    expect(aHoraCentro(null)).toBe("");
  });
});

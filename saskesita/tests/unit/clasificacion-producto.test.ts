import { describe, expect, it } from "vitest";
import {
  prepararClasificacion,
  type ClasificacionInput,
} from "@/lib/datos/clasificacion-producto";

const VACIA: ClasificacionInput = {
  fabricanteId: null,
  franquiciaId: null,
  escala: null,
  alturaCm: null,
  material: null,
};

describe("prepararClasificacion (M1, editor de producto)", () => {
  it("vacía da todo null", () => {
    expect(prepararClasificacion(VACIA)).toEqual({
      ok: true,
      valor: {
        fabricante_id: null,
        franquicia_id: null,
        escala: null,
        altura_cm: null,
        material: null,
      },
    });
  });

  it("recorta textos, convierte '' en null y redondea la altura a un decimal", () => {
    expect(
      prepararClasificacion({
        fabricanteId: "f1",
        franquiciaId: "",
        escala: " 1/7 ",
        alturaCm: 15.25,
        material: "  ",
      }),
    ).toEqual({
      ok: true,
      valor: {
        fabricante_id: "f1",
        franquicia_id: null,
        escala: "1/7",
        altura_cm: 15.3,
        material: null,
      },
    });
  });

  it.each([0, 0.04, 999.96, 1000, -3, Number.NaN])(
    "rechaza la altura %s",
    (alturaCm) => {
      expect(prepararClasificacion({ ...VACIA, alturaCm })).toEqual({
        ok: false,
        error: "La altura debe ser mayor que 0 y menor que 1000 cm.",
      });
    },
  );

  it("rechaza una escala de más de 20 caracteres", () => {
    expect(prepararClasificacion({ ...VACIA, escala: "x".repeat(21) })).toEqual({
      ok: false,
      error: "La escala admite hasta 20 caracteres (ej. 1/7).",
    });
  });

  it("rechaza un material de más de 80 caracteres", () => {
    expect(prepararClasificacion({ ...VACIA, material: "x".repeat(81) })).toEqual({
      ok: false,
      error: "El material admite hasta 80 caracteres.",
    });
  });
});

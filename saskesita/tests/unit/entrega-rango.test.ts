/**
 * Sección 3 §8 · «Paquetería: llega en N–M días hábiles»: N y M salen de
 * `tiempos_entrega` (A.5), nunca de valores fijos.
 */
import { describe, expect, it } from "vitest";
import { rangoEntrega } from "@/lib/checkout/entrega";

describe("rangoEntrega", () => {
  it("sin tiempos o sin paqueterías no hay rango", () => {
    expect(rangoEntrega(null)).toBeNull();
    expect(rangoEntrega({ paqueteria: {}, acapulco: "" })).toBeNull();
  });

  it("toma el menor mínimo y el mayor máximo", () => {
    expect(
      rangoEntrega({
        paqueteria: { estafeta: { min: 3, max: 5 }, fedex: { min: 2, max: 4 }, correos: { min: 5, max: 10 } },
        acapulco: "",
      }),
    ).toEqual({ min: 2, max: 10 });
  });

  it("con una sola paquetería, su propio rango", () => {
    expect(rangoEntrega({ paqueteria: { fedex: { min: 2, max: 4 } }, acapulco: "" })).toEqual({ min: 2, max: 4 });
  });
});

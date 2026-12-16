/**
 * Sección 3 §6 y §7 · qué etiqueta lleva la tarjeta: el motivo de «no se puede
 * comprar» manda; luego preventa (con mes y año), últimas piezas y existencia.
 */
import { describe, expect, it } from "vitest";
import { estadoTarjeta } from "@/lib/tienda/estado-tarjeta";

describe("estadoTarjeta", () => {
  it("el motivo manda sobre todo lo demás", () => {
    expect(estadoTarjeta({ preventa: true, motivoNoComprable: "cupo_lleno" })).toEqual({
      tipo: "no_comprable",
      motivo: "cupo_lleno",
    });
  });

  it("favoritos guardados antes: `agotado` sin motivo cuenta como «agotado»", () => {
    expect(estadoTarjeta({ agotado: true, stockTotal: 0 })).toEqual({ tipo: "no_comprable", motivo: "agotado" });
  });

  it("preventa: «llega {mes de año}» o sin fecha", () => {
    expect(estadoTarjeta({ preventa: true, fechaEstimada: "2027-03-15" })).toEqual({
      tipo: "preventa",
      llega: "marzo de 2027",
    });
    expect(estadoTarjeta({ preventa: true })).toEqual({ tipo: "preventa", llega: null });
  });

  it("últimas piezas de 1 a 3; existencia con más o sin dato", () => {
    expect(estadoTarjeta({ stockTotal: 2 })).toEqual({ tipo: "ultimas", piezas: 2 });
    expect(estadoTarjeta({ stockTotal: 4 })).toEqual({ tipo: "existencia" });
    expect(estadoTarjeta({})).toEqual({ tipo: "existencia" });
  });
});

/** Fase 6 · revisión rápida (spec panel-hoy §3): motivos frecuentes y «cuadra / no cuadra». */
import { describe, expect, it } from "vitest";
import { MOTIVOS_RECHAZO, textoCuadre } from "@/lib/comprobantes/revision-rapida";

describe("revisión rápida", () => {
  it("los motivos frecuentes son los de la maqueta y cumplen el mínimo de 5 caracteres", () => {
    expect(MOTIVOS_RECHAZO.map((m) => m.chip)).toEqual([
      "No se ve la referencia",
      "El monto no coincide",
      "No es de esta cuenta",
    ]);
    for (const m of MOTIVOS_RECHAZO) expect(m.texto.length).toBeGreaterThanOrEqual(5);
  });

  it("«El monto no coincide» marca «Falta dinero» (A.5, COH-19): un pago de menos no gasta un intento de la clienta", () => {
    expect(MOTIVOS_RECHAZO.filter((m) => m.incompleto).map((m) => m.chip)).toEqual(["El monto no coincide"]);
  });

  it("dice si la suma de la ronda cuadra con lo esperado", () => {
    expect(textoCuadre(1350, 1350)).toBe("✓ Cuadra con lo esperado.");
    expect(textoCuadre(1350, 1340)).toBe("No cuadra: faltan $10.00.");
    expect(textoCuadre(1350, 1400)).toBe("No cuadra: sobran $50.00 (se le ofrece como pago de más).");
    expect(textoCuadre(1350, Number.NaN)).toBeNull();
    expect(textoCuadre(1350, 0)).toBeNull();
  });
});

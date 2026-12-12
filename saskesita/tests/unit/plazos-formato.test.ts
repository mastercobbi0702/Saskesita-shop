/** Fase 3g · fechas de los plazos en hora del Centro (spec §1.6 y §4). */
import { describe, expect, it } from "vitest";
import { fechaDia, fechaHoraCentro, masDias, mesAnio } from "@/lib/plazos/formato";

describe("formato de plazos", () => {
  it("un instante en UTC se muestra en hora del Centro con su etiqueta", () => {
    // 2026-11-30 00:40 UTC = domingo 29 de noviembre, 6:40 p. m. en el Centro.
    const t = fechaHoraCentro("2026-11-30T00:40:00Z");
    expect(t).toMatch(/^dom 29 de nov, 6:40\sp\.\s?m\.\s\(hora del Centro\)$/);
  });

  it("una fecha sin hora no cambia de día", () => {
    expect(fechaDia("2027-11-28")).toBe("28 de noviembre de 2027");
    expect(mesAnio("2027-03-31")).toBe("marzo de 2027");
  });

  it("masDias suma días corridos a un instante", () => {
    expect(masDias("2026-12-01T05:59:59Z", 3)).toBe("2026-12-04T05:59:59.000Z");
  });
});

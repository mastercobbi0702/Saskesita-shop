/**
 * Sección 3 §3, pieza 7 · lo que falta para el cierre de una preventa: con
 * segundos, o por minuto con «reducir movimiento»; nada si ya cerró.
 */
import { describe, expect, it } from "vitest";
import { restante } from "@/lib/tienda/contador";

const CIERRE = "2027-01-01T00:00:00Z";

describe("restante", () => {
  it("días, horas, minutos y segundos con dos cifras", () => {
    expect(restante(CIERRE, Date.parse("2026-12-29T21:47:51Z"), true)).toBe("2 d 02 h 12 min 09 s");
  });

  it("por minuto: sin segundos", () => {
    expect(restante(CIERRE, Date.parse("2026-12-29T21:47:51Z"), false)).toBe("2 d 02 h 12 min");
  });

  it("menos de un día: sin días", () => {
    expect(restante(CIERRE, Date.parse("2026-12-31T23:00:30Z"), true)).toBe("00 h 59 min 30 s");
  });

  it("ya cerró o la fecha no sirve: null", () => {
    expect(restante(CIERRE, Date.parse("2027-01-01T00:00:00Z"), true)).toBeNull();
    expect(restante("no-es-fecha", Date.now(), true)).toBeNull();
  });
});

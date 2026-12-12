/**
 * 3j · Días hábiles del panel (A.2): espejo de dias_habiles_entre y
 * _mas_dias_habiles. Lunes 14 de septiembre de 2026; el 16 es oficial (fijo)
 * y el 18 es un día que agregó la administradora (no fijo).
 */
import { describe, expect, it } from "vitest";
import { diasHabilesEntre, finDelDiaHabil, indiceInhabiles } from "@/lib/plazos/dias-habiles";

const INH = indiceInhabiles([
  { fecha: "2026-09-16", fijo: true },
  { fecha: "2026-09-18", fijo: false },
]);
const LUNES_14 = "2026-09-14T16:00:00Z";

describe("diasHabilesEntre", () => {
  it("cuenta (lunes 14, lunes 21] sin fin de semana, sin el 16 y sin el 18 agregado", () => {
    expect(diasHabilesEntre(LUNES_14, "2026-09-21T16:00:00Z", INH)).toBe(3);
  });

  it("con soloFijos el día agregado sí cuenta (plazos de la tienda)", () => {
    expect(diasHabilesEntre(LUNES_14, "2026-09-21T16:00:00Z", INH, true)).toBe(4);
  });

  it("usa la fecha del Centro: las 03:00 UTC del 15 todavía son el 14 en Acapulco", () => {
    expect(diasHabilesEntre("2026-09-15T03:00:00Z", "2026-09-15T17:00:00Z", INH)).toBe(1);
  });

  it("si `hasta` no pasa del día de `desde`, da 0", () => {
    expect(diasHabilesEntre(LUNES_14, "2026-09-14T23:00:00Z", INH)).toBe(0);
    expect(diasHabilesEntre("2026-09-21T16:00:00Z", LUNES_14, INH)).toBe(0);
  });
});

describe("finDelDiaHabil", () => {
  it("3 hábiles desde el lunes 14 vencen el lunes 21 a las 23:59:59 del Centro", () => {
    expect(finDelDiaHabil(LUNES_14, 3, INH).toISOString()).toBe("2026-09-22T05:59:59.000Z");
  });

  it("con soloFijos, el 18 agregado cuenta y vence el viernes 18", () => {
    expect(finDelDiaHabil(LUNES_14, 3, INH, true).toISOString()).toBe("2026-09-19T05:59:59.000Z");
  });

  it("n = 0 es el fin del mismo día; fuera de rango truena", () => {
    expect(finDelDiaHabil(LUNES_14, 0, INH).toISOString()).toBe("2026-09-15T05:59:59.000Z");
    expect(() => finDelDiaHabil(LUNES_14, -1, INH)).toThrow(RangeError);
    expect(() => finDelDiaHabil(LUNES_14, 1.5, INH)).toThrow(RangeError);
  });
});

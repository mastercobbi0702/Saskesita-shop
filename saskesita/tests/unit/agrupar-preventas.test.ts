import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agruparPorMes } from "@/lib/catalogo/agrupar-preventas";

/**
 * Preventas por mes de llegada (Sección 6 §2.2). Debe dar lo mismo con el
 * servidor en UTC (Vercel) que en hora del Centro: las fechas sin hora no se
 * convierten de zona (maestro §10).
 */
const ITEMS = [
  { id: "a", llegada: "2026-10-20" }, // mes pasado → «Llegan pronto»
  { id: "b", llegada: "2027-03-15" },
  { id: "c", llegada: null }, // sin fecha
  { id: "d", llegada: "2026-11-30" }, // mes actual
  { id: "e", llegada: "2027-03-01" },
];

describe.each(["UTC", "America/Mexico_City"])("agruparPorMes con TZ=%s", (tz) => {
  let antes: string | undefined;
  beforeAll(() => {
    antes = process.env.TZ;
    process.env.TZ = tz;
  });
  afterAll(() => {
    if (antes === undefined) delete process.env.TZ;
    else process.env.TZ = antes;
  });

  it("«Llegan pronto», los meses en orden y al final «Fecha por confirmar»", () => {
    const grupos = agruparPorMes(ITEMS, "2026-11");
    expect(grupos.map((g) => [g.titulo, g.items.map((i) => i.id)])).toEqual([
      ["Llegan pronto", ["a"]],
      ["Llegan en noviembre de 2026", ["d"]],
      ["Llegan en marzo de 2027", ["b", "e"]],
      ["Fecha por confirmar", ["c"]],
    ]);
  });

  it("sin productos no hay grupos", () => {
    expect(agruparPorMes([], "2026-11")).toEqual([]);
  });
});

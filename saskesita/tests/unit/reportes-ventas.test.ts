/** Fase 6 · «Ventas por mes» en Reportes (spec panel-hoy §1, «Métricas»). */
import { describe, expect, it } from "vitest";
import { agruparVentasPorMes, nombreMes } from "@/lib/reportes/ventas";

describe("ventas por mes", () => {
  it("junta existencia y preventa por mes, del más nuevo al más viejo", () => {
    expect(
      agruparVentasPorMes([
        { mes: "2026-10", tipo: "existencia", pedidos: 2, piezas: 3, monto: 900 },
        { mes: "2026-11", tipo: "preventa", pedidos: 1, piezas: 1, monto: "450.50" },
        { mes: "2026-11", tipo: "existencia", pedidos: 4, piezas: 5, monto: 1200 },
      ]),
    ).toEqual([
      { mes: "2026-11", existencia: { pedidos: 4, monto: 1200 }, preventa: { pedidos: 1, monto: 450.5 }, total: 1650.5 },
      { mes: "2026-10", existencia: { pedidos: 2, monto: 900 }, preventa: { pedidos: 0, monto: 0 }, total: 900 },
    ]);
  });

  it("nombra el mes sin moverse de zona", () => {
    expect(nombreMes("2026-11")).toBe("noviembre de 2026");
    expect(nombreMes("2027-01")).toBe("enero de 2027");
  });
});

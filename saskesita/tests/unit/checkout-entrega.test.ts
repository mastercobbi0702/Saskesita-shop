/** 3h · Entrega estimada antes de pagar (LFPC 7 Bis y 53 fr. IV; A.5). */
import { describe, expect, it } from "vitest";
import {
  entregaEstimada,
  fechaLarga,
  hoyEnTienda,
  llegadaEstimada,
  masDiasHabiles,
  mesAnio,
  type TiemposEntrega,
} from "@/lib/checkout/entrega";

const TIEMPOS: TiemposEntrega = {
  paqueteria: { estafeta: { min: 3, max: 5 } },
  acapulco: "de 1 a 3 días",
};

describe("3h · fechas en hora del Centro", () => {
  it("hoyEnTienda: a las 02:00 UTC todavía es el día anterior en el Centro", () => {
    expect(hoyEnTienda(new Date("2026-12-02T02:00:00Z"))).toBe("2026-12-01");
  });
  it("masDiasHabiles salta sábado y domingo; el día del hecho no cuenta", () => {
    expect(masDiasHabiles("2026-12-04", 1)).toBe("2026-12-07"); // viernes → lunes
    expect(masDiasHabiles("2026-12-01", 3)).toBe("2026-12-04"); // martes → viernes
  });
  it("formatos", () => {
    expect(fechaLarga("2026-12-07")).toBe("7 de diciembre de 2026");
    expect(mesAnio("2027-03-15")).toBe("marzo de 2027");
  });
});

describe("3h · entregaEstimada", () => {
  const hoy = "2026-12-01";
  it("existencia: rango de fechas con la paquetería", () => {
    expect(
      entregaEstimada({ articulos: [{ esPreventa: false }], metodo: "transferencia_manual", paqueteria: "estafeta", tiempos: TIEMPOS, hoy }),
    ).toBe("Entrega estimada: entre el 4 de diciembre de 2026 y el 8 de diciembre de 2026 con Estafeta.");
  });
  it("solo preventa: mes y año de la llegada más el pago del saldo y la paquetería", () => {
    expect(
      entregaEstimada({ articulos: [{ esPreventa: true, fechaEstimada: "2027-03-15" }], metodo: "transferencia_manual", paqueteria: "estafeta", tiempos: TIEMPOS, hoy }),
    ).toBe("Entrega estimada: marzo de 2027 más el tiempo de pago de tu saldo y de 3 a 5 días hábiles de paquetería.");
  });
  it("mixto: lo de existencia sale con la preventa (la más tardía)", () => {
    expect(
      entregaEstimada({
        articulos: [{ esPreventa: false }, { esPreventa: true, fechaEstimada: "2027-01-10" }, { esPreventa: true, fechaEstimada: "2027-03-15" }],
        metodo: "transferencia_manual", paqueteria: "estafeta", tiempos: TIEMPOS, hoy,
      }),
    ).toBe("Tus piezas de existencia se envían junto con la preventa: entrega estimada marzo de 2027 más paquetería.");
  });
  it("contra entrega: el texto de Acapulco", () => {
    expect(
      entregaEstimada({ articulos: [{ esPreventa: false }], metodo: "contra_entrega", paqueteria: "estafeta", tiempos: TIEMPOS, hoy }),
    ).toBe("Entrega estimada en Acapulco: de 1 a 3 días.");
  });
  it("sin tiempos capturados para la paquetería: null (el bloque no inventa fechas)", () => {
    expect(
      entregaEstimada({ articulos: [{ esPreventa: false }], metodo: "transferencia_manual", paqueteria: "fedex", tiempos: TIEMPOS, hoy }),
    ).toBeNull();
  });
  it("llegadaEstimada: carrito viejo sin fecha → null", () => {
    expect(llegadaEstimada([{ esPreventa: true }])).toBeNull();
    expect(llegadaEstimada([{ esPreventa: true, fechaEstimada: "2027-03-15" }])).toBe("marzo de 2027");
  });
});

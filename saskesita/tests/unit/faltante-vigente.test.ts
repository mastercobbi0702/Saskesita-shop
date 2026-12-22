/**
 * B3-bis T23 · Regla única de «lo que falta» (faltante vigente): es el faltante de
 * la ronda rechazada más reciente que lo tenga (de «monto incompleto»), aunque
 * después haya rondas rechazadas por otro motivo; si una posterior también fue de
 * «monto incompleto», manda la suya. Sin ninguna así, no hay faltante. La usan
 * «Mi pedido», los correos de pago (al enviarse) y el panel.
 */
import { describe, expect, it } from "vitest";
import {
  elegirCierraReactivar,
  faltanteDe,
  faltanteVigente,
  porPagarAhora,
  rondaConFaltante,
} from "@/lib/mi-pedido/reglas";
import type { PagoMiPedido, RondaPrevia } from "@/lib/mi-pedido/tipos";

const incompleto = (ronda: number, faltante: number): RondaPrevia => ({
  ronda, estado: "rechazado", motivo_rechazo: "El monto no coincide.", revisado_en: "2026-12-01T18:00:00Z", faltante,
});
const otro = (ronda: number): RondaPrevia => ({
  ronda, estado: "rechazado", motivo_rechazo: "No se lee.", revisado_en: "2026-12-01T18:00:00Z", faltante: null,
});

const pago = (rondas_previas: RondaPrevia[]): PagoMiPedido => ({
  concepto: "completo", tipo: "transferencia_manual", monto: 1050, vence_en: "2099-01-01T18:00:00Z",
  puede_subir: true, motivo_no_subir: null, puede_reemplazar: false, intentos_restantes: 2,
  ronda: [], rondas_previas,
});

describe("regla única de «lo que falta» (B3-bis T23)", () => {
  it.each<[string, RondaPrevia[], number, number | null]>([
    ["incompleto → otro: sigue faltando lo de la ronda 1", [incompleto(1, 100), otro(2)], 100, 1],
    ["incompleto → otro → otro: sigue faltando lo de la ronda 1", [incompleto(1, 100), otro(2), otro(3)], 100, 1],
    ["incompleto → incompleto: manda la más reciente", [incompleto(1, 100), incompleto(2, 40)], 40, 2],
    ["otro → incompleto: lo de la ronda 2", [otro(1), incompleto(2, 100)], 100, 2],
    ["solo otro: no hay faltante", [otro(1), otro(2)], 0, null],
    ["sin rondas: no hay faltante", [], 0, null],
  ])("%s", (_caso, rondas, faltante, ronda) => {
    expect(faltanteVigente(rondas)).toBe(faltante);
    expect(rondaConFaltante(rondas)?.ronda ?? null).toBe(ronda);
    expect(faltanteDe(pago(rondas))).toBe(faltante);
    expect(porPagarAhora(pago(rondas))).toBe(faltante > 0 ? faltante : 1050);
  });

  it("no depende del orden: filas de comprobantes sueltas (varias por ronda) dan lo mismo", () => {
    const filas = [
      { ronda: 3, estado: "rechazado", faltante: null },
      { ronda: 1, estado: "rechazado", faltante: 100 },
      { ronda: 2, estado: "rechazado", faltante: 40 },
      { ronda: 2, estado: "rechazado", faltante: 40 },
      { ronda: 1, estado: "rechazado", faltante: 100 },
    ];
    expect(faltanteVigente(filas)).toBe(40);
  });

  it("solo cuentan las rondas rechazadas (una en revisión o aceptada no fija faltante)", () => {
    expect(faltanteVigente([{ ronda: 1, estado: "en_revision", faltante: 100 }])).toBe(0);
    expect(faltanteVigente([{ ronda: 1, estado: "aceptado", faltante: 100 }])).toBe(0);
  });

  it("los montos de la BD llegan como texto en numeric: se leen como número", () => {
    expect(faltanteVigente([{ ronda: 1, estado: "rechazado", faltante: "100.50" as unknown as number }])).toBe(100.5);
  });
});

// B4-bis T15 (T&C 4.7): «Si todavía quieres tu pedido, no elijas» solo si elegir de verdad cierra una
// reactivación posible: lo recibido («pago_incompleto»), cancelado por plazo, dentro de la ventana del
// tardío y con la guarda de aprobar_revision en true (`reactivable`, _pedido_reactivable de la BD).
describe("elegirCierraReactivar (B4-bis T15)", () => {
  const plazo = { origen: "plazo", tardio_hasta: "2099-01-08T18:00:00Z" };
  const AHORA = Date.parse("2098-12-31T18:00:00Z");

  it("lo recibido de un cancelado por plazo, reactivable y en la ventana: sí", () => {
    expect(elegirCierraReactivar("pago_incompleto", plazo, true, AHORA)).toBe(true);
  });

  it.each<[string, string, typeof plazo | null, boolean, number]>([
    ["no reactivable (saldo a favor o cupón devueltos)", "pago_incompleto", plazo, false, AHORA],
    ["otra causa", "revocacion", plazo, true, AHORA],
    ["cancelado por la clienta", "pago_incompleto", { ...plazo, origen: "clienta" }, true, AHORA],
    ["sin ventana del tardío", "pago_incompleto", { ...plazo, tardio_hasta: null as never }, true, AHORA],
    ["ya pasó la ventana", "pago_incompleto", plazo, true, Date.parse("2099-01-09T00:00:00Z")],
    ["sin cancelación", "pago_incompleto", null, true, AHORA],
  ])("%s: no", (_caso, causa, cancelacion, reactivable, ahora) => {
    expect(elegirCierraReactivar(causa, cancelacion, reactivable, ahora)).toBe(false);
  });
});

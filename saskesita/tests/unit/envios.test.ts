import { describe, expect, it } from "vitest";
import {
  estadosSiguientes,
  PAQUETERIAS,
  requiereSaldoLiquidado,
  transicionPermitida,
  TRANSICIONES,
} from "@/lib/envios";

/**
 * Pruebas unitarias puras de la máquina de transiciones de estado de pedido
 * (`@/lib/envios`, CQ-02). Validan el flujo permitido y las reglas de saldo de
 * preventa sin tocar la base de datos.
 */
describe("transicionPermitida", () => {
  it("permite el flujo principal del pedido", () => {
    expect(transicionPermitida("pagado", "en_preparacion")).toBe(true);
    expect(transicionPermitida("en_preparacion", "enviado")).toBe(true);
    expect(transicionPermitida("enviado", "en_reparto")).toBe(true);
    expect(transicionPermitida("en_reparto", "entregado")).toBe(true);
  });

  it("permite cancelar desde estados operativos", () => {
    expect(transicionPermitida("pendiente_pago", "cancelado")).toBe(true);
    expect(transicionPermitida("preventa_anticipo", "cancelado")).toBe(true);
    expect(transicionPermitida("enviado", "cancelado")).toBe(true);
  });

  it("no resucita un pedido entregado ni cancelado", () => {
    expect(transicionPermitida("entregado", "enviado")).toBe(false);
    expect(transicionPermitida("entregado", "cancelado")).toBe(false);
    expect(transicionPermitida("cancelado", "pagado")).toBe(false);
  });

  it("rechaza saltos no permitidos del flujo", () => {
    expect(transicionPermitida("pendiente_pago", "entregado")).toBe(false);
    expect(transicionPermitida("pagado", "en_reparto")).toBe(false);
  });
});

describe("estadosSiguientes", () => {
  it("devuelve los destinos válidos del estado actual", () => {
    expect(estadosSiguientes("en_reparto")).toEqual(["entregado", "cancelado"]);
  });

  it("devuelve un arreglo vacío para estados terminales", () => {
    expect(estadosSiguientes("entregado")).toEqual([]);
    expect(estadosSiguientes("cancelado")).toEqual([]);
  });

  it("coincide con el mapa TRANSICIONES", () => {
    expect(estadosSiguientes("pagado")).toEqual(TRANSICIONES.pagado);
  });
});

describe("requiereSaldoLiquidado", () => {
  it("exige saldo liquidado al preparar o enviar mercancía", () => {
    expect(requiereSaldoLiquidado("en_preparacion")).toBe(true);
    expect(requiereSaldoLiquidado("enviado")).toBe(true);
  });

  it("no exige saldo liquidado en otros estados", () => {
    expect(requiereSaldoLiquidado("cancelado")).toBe(false);
    expect(requiereSaldoLiquidado("entregado")).toBe(false);
    expect(requiereSaldoLiquidado("en_reparto")).toBe(false);
  });
});

describe("PAQUETERIAS", () => {
  it("expone las paqueterías válidas", () => {
    expect(PAQUETERIAS).toEqual(["estafeta", "fedex", "correos"]);
  });
});

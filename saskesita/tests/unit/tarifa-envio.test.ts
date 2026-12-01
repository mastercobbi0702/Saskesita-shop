/**
 * 3h · `calcularEnvio`, espejo en TS de la tarifa por piezas de `crear_pedido`
 * (decisión 8; spec A.5). Recorre el MISMO fixture que la prueba SQL de 3b:
 * lo que se cobra es lo que se muestra (LFPC 7 Bis).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { calcularEnvio } from "@/lib/envio/tarifa";
import type { MetodoPago, Paqueteria } from "@/types/database";

interface Caso {
  nombre: string;
  paqueteria: Paqueteria;
  metodo: MetodoPago;
  piezas: number;
  subtotal: number;
  esperado: number;
}
const CASOS = JSON.parse(
  readFileSync(resolve(process.cwd(), "tests/fixtures/casos-tarifa-envio.json"), "utf8"),
) as {
  tarifas: Record<Paqueteria, number>;
  tarifasDesde4: Record<Paqueteria, number>;
  umbral: number;
  casos: Caso[];
};

describe("3h · calcularEnvio (fixture compartido con 3b)", () => {
  it.each(CASOS.casos)("$nombre", (c) => {
    expect(
      calcularEnvio({
        tarifas: CASOS.tarifas,
        tarifasDesde4: CASOS.tarifasDesde4,
        umbral: CASOS.umbral,
        paqueteria: c.paqueteria,
        piezas: c.piezas,
        subtotal: c.subtotal,
        metodo: c.metodo,
      }),
    ).toBe(c.esperado);
  });

  it("sin tarifa desde 4 capturada todavía, 5 piezas cobran la de 1 a 3", () => {
    expect(
      calcularEnvio({
        tarifas: CASOS.tarifas,
        tarifasDesde4: {},
        umbral: CASOS.umbral,
        paqueteria: "fedex",
        piezas: 5,
        subtotal: 500,
        metodo: "transferencia_manual",
      }),
    ).toBe(CASOS.tarifas.fedex);
  });

  it("Mercado Pago cobra el envío igual que la transferencia", () => {
    const base = {
      tarifas: CASOS.tarifas,
      tarifasDesde4: CASOS.tarifasDesde4,
      umbral: CASOS.umbral,
      paqueteria: "estafeta" as const,
      piezas: 4,
      subtotal: 400,
    };
    expect(calcularEnvio({ ...base, metodo: "mercadopago" })).toBe(
      calcularEnvio({ ...base, metodo: "transferencia_manual" }),
    );
  });
});

/**
 * 3h · Resumen del checkout: el mismo cálculo que `crear_pedido` (0036 §B1).
 * Todo se hace en centavos enteros para que el redondeo sea el de Postgres
 * (`round(…, 2)`, mitad hacia arriba en positivos).
 */
import { describe, expect, it } from "vitest";
import {
  anticipoMinimo,
  anticipoParaEnviar,
  calcularResumen,
  type EntradaResumen,
} from "@/lib/checkout/resumen";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";

function art(o: Partial<ArticuloCarrito> & { varianteId: string; precio: number }): ArticuloCarrito {
  return {
    slug: "s", nombre: "N", categoria: "C", emoji: "🎎", varianteDesc: null,
    esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50, ...o,
  };
}
const base: Omit<EntradaResumen, "articulos"> = {
  anticipos: {},
  tarifas: { estafeta: 200, fedex: 250, correos: 100 },
  tarifasDesde4: { estafeta: 260, fedex: 320, correos: 150 },
  umbral: 5000, paqueteria: "estafeta", metodo: "transferencia_manual",
  descuentoCupon: 0, saldoDisponible: 0, usarSaldo: false,
};

describe("3h · anticipoMinimo", () => {
  it("porcentaje: redondea como Postgres (333.33 al 50 % = 166.67)", () => {
    expect(anticipoMinimo({ precio: 333.33, cantidad: 1, anticipoPct: 50, anticipoMinimoMonto: null })).toBe(166.67);
  });
  it("monto por pieza × cantidad, sin pasar del total", () => {
    expect(anticipoMinimo({ precio: 1000, cantidad: 3, anticipoPct: null, anticipoMinimoMonto: 300 })).toBe(900);
    expect(anticipoMinimo({ precio: 200, cantidad: 2, anticipoPct: null, anticipoMinimoMonto: 300 })).toBe(400);
  });
  it("sin porcentaje ni monto (carrito viejo de contado marcado preventa): 100 %", () => {
    expect(anticipoMinimo({ precio: 500, cantidad: 2, anticipoPct: null })).toBe(1000);
  });
});

describe("3h · calcularResumen", () => {
  it("contado de 4 piezas: tarifa desde 4 y todo se paga hoy", () => {
    const r = calcularResumen({ ...base, articulos: [art({ varianteId: "a", precio: 100, cantidad: 4 })] });
    expect(r).toMatchObject({ piezas: 4, subtotal: 400, envio: 260, total: 660, hoy: 660, saldoPosterior: 0, aPagar: 660, mixto: false });
  });

  it("preventa sin anticipo elegido: paga el mínimo; con «Pagar completo», saldo 0", () => {
    const pv = art({ varianteId: "p", precio: 1000, esPreventa: true, anticipoPct: 30 });
    const minimo = calcularResumen({ ...base, articulos: [pv] });
    expect(minimo.preventa).toEqual([{ varianteId: "p", minimo: 300, maximo: 1000, elegido: 300 }]);
    expect(minimo).toMatchObject({ total: 1200, saldoPosterior: 700, hoy: 500 });
    const completo = calcularResumen({ ...base, articulos: [pv], anticipos: { p: 1000 } });
    expect(completo).toMatchObject({ saldoPosterior: 0, hoy: 1200 });
  });

  it("el anticipo elegido se acota entre el mínimo y el total", () => {
    const pv = art({ varianteId: "p", precio: 1000, esPreventa: true, anticipoPct: 30 });
    expect(calcularResumen({ ...base, articulos: [pv], anticipos: { p: 10 } }).preventa[0].elegido).toBe(300);
    expect(calcularResumen({ ...base, articulos: [pv], anticipos: { p: 5000 } }).preventa[0].elegido).toBe(1000);
    expect(calcularResumen({ ...base, articulos: [pv], anticipos: { p: 450.556 } }).preventa[0].elegido).toBe(450.56);
  });

  it("mixto: lo marca, y el cupón no aplica con preventa", () => {
    const r = calcularResumen({
      ...base, descuentoCupon: 50,
      articulos: [art({ varianteId: "a", precio: 100 }), art({ varianteId: "p", precio: 1000, esPreventa: true, anticipoPct: 50 })],
    });
    expect(r).toMatchObject({ mixto: true, tienePreventa: true, descuento: 0 });
  });

  it("cupón de contado: descuenta del subtotal, no del envío", () => {
    const r = calcularResumen({ ...base, descuentoCupon: 50, articulos: [art({ varianteId: "a", precio: 100 })] });
    expect(r).toMatchObject({ subtotal: 100, envio: 200, descuento: 50, total: 250, aPagar: 250 });
  });

  it("saldo a favor: no pasa de lo que se paga hoy", () => {
    const r = calcularResumen({ ...base, saldoDisponible: 1000, usarSaldo: true, articulos: [art({ varianteId: "a", precio: 100 })] });
    expect(r).toMatchObject({ hoy: 300, saldoAplicado: 300, aPagar: 0 });
  });

  it("anticipoParaEnviar: null si es el mínimo (la BD lo calcula), el monto si es mayor", () => {
    expect(anticipoParaEnviar({ varianteId: "p", minimo: 300, maximo: 1000, elegido: 300 })).toBeNull();
    expect(anticipoParaEnviar({ varianteId: "p", minimo: 300, maximo: 1000, elegido: 450.5 })).toBe(450.5);
  });
});

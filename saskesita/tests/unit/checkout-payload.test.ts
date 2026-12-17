/**
 * B2 T6 · A/H1 (T&C 3.2): «el precio que aceptas es el que pagas».
 *
 * `armarPedido(resumen, articulos)` arma lo que el checkout manda a
 * `crearPedidoAction`: cada renglón con el precio que vio la clienta (y, en
 * preventa, el anticipo mínimo), y las cifras del resumen que aceptó
 * (`esperado`). `paraCrearPedido` lo pasa al payload de `crear_pedido`
 * (snake_case, en centavos), que compara todo al centavo (D8).
 */
import { describe, expect, it } from "vitest";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { armarPedido, paraCrearPedido } from "@/lib/checkout/payload";
import { calcularResumen } from "@/lib/checkout/resumen";

const TARIFAS = { estafeta: 200, fedex: 250, correos: 100 };

function articulo(p: Partial<ArticuloCarrito> & Pick<ArticuloCarrito, "varianteId" | "precio">): ArticuloCarrito {
  return {
    slug: p.varianteId,
    nombre: `Figura ${p.varianteId}`,
    categoria: "Figuras",
    varianteDesc: null,
    esPreventa: false,
    anticipoPct: null,
    cantidad: 1,
    stockMax: 10,
    ...p,
  };
}

const CONTADO = articulo({ varianteId: "c1", precio: 150.5, cantidad: 2 });
const PREVENTA = articulo({ varianteId: "p1", precio: 999.99, esPreventa: true, anticipoPct: 30, cantidad: 3, stockMax: 99 });
const PREVENTA_MONTO = articulo({ varianteId: "p2", precio: 1200, esPreventa: true, anticipoPct: null, anticipoMinimoMonto: 250, cantidad: 1, stockMax: 99 });

function resumenDe(articulos: ArticuloCarrito[], anticipos: Record<string, number> = {}, saldo = 0) {
  return calcularResumen({
    articulos,
    anticipos,
    tarifas: TARIFAS,
    tarifasDesde4: {},
    umbral: 5000,
    paqueteria: "estafeta",
    metodo: "transferencia_manual",
    descuentoCupon: 0,
    saldoDisponible: saldo,
    usarSaldo: saldo > 0,
  });
}

describe("armarPedido", () => {
  it("cada renglón lleva su precio; el anticipo solo si supera el mínimo; el mínimo solo en preventa", () => {
    const articulos = [CONTADO, PREVENTA, PREVENTA_MONTO];
    const resumen = resumenDe(articulos, { p1: 1500.1 }, 300);
    const { items } = armarPedido(resumen, articulos);

    expect(items).toEqual([
      { varianteId: "c1", cantidad: 2, precio: 150.5, anticipo: null },
      // 999.99 × 3 al 30 % = 899.991 → 899.99; eligió 1500.10.
      { varianteId: "p1", cantidad: 3, precio: 999.99, anticipo: 1500.1, anticipoMinimo: 899.99 },
      // Mínimo por monto: 250 por pieza; con el mínimo, el anticipo viaja null.
      { varianteId: "p2", cantidad: 1, precio: 1200, anticipo: null, anticipoMinimo: 250 },
    ]);
    expect(items[0]).not.toHaveProperty("anticipoMinimo");
  });

  it("esperado = total, hoy y lo que se paga hoy del resumen, en pesos con 2 decimales", () => {
    const articulos = [CONTADO, PREVENTA];
    const resumen = resumenDe(articulos, {}, 100.25);
    const { esperado } = armarPedido(resumen, articulos);

    expect(esperado).toEqual({ total: resumen.total, hoy: resumen.hoy, aPagar: resumen.aPagar });
    // 301 + 2999.97 + 200 de envío; hoy = 301 + 899.99 + 200; a pagar = hoy − 100.25.
    expect(esperado).toEqual({ total: 3500.97, hoy: 1400.99, aPagar: 1300.74 });
    for (const n of Object.values(esperado)) expect(Math.round(n * 100) / 100).toBe(n);
  });

  it("un precio con más de 2 decimales viaja redondeado como lo cobra el resumen", () => {
    const raro = articulo({ varianteId: "r1", precio: 99.999 });
    const { items, esperado } = armarPedido(resumenDe([raro]), [raro]);
    expect(items[0].precio).toBe(100);
    expect(esperado.total).toBe(300);
  });
});

describe("paraCrearPedido", () => {
  it("pasa los renglones y las cifras al payload de crear_pedido, en centavos", () => {
    const p = paraCrearPedido({
      items: [
        { varianteId: "c1", cantidad: 2.7, precio: 150.504, anticipo: null },
        { varianteId: "p1", cantidad: 1, precio: 999.99, anticipo: 450.556, anticipoMinimo: 300.004 },
      ],
      esperado: { total: 1250.5, hoy: 1050.004, aPagar: 1050 },
    });
    expect(p).toEqual({
      items: [
        { variante_id: "c1", cantidad: 2, precio: 150.5 },
        { variante_id: "p1", cantidad: 1, precio: 999.99, anticipo: 450.56, anticipo_minimo: 300 },
      ],
      esperado: { total: 1250.5, hoy: 1050, a_pagar: 1050 },
    });
  });

  it("sin precio ni esperado (pestaña vieja), no los manda: crear_pedido no compara", () => {
    const p = paraCrearPedido({
      items: [{ varianteId: "c1", cantidad: 1 } as never],
    });
    expect(p).toEqual({ items: [{ variante_id: "c1", cantidad: 1 }] });
  });
});

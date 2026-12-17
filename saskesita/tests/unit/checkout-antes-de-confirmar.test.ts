/**
 * B2 T8 · A/H10 (docs/legal §4.2): la línea de lo que se paga en «Antes de
 * confirmar» dice la verdad según el método y el saldo a favor:
 *  - transferencia: «Hoy pagas» y la línea de las 48 horas;
 *  - contra entrega: «Pagas al recibir, en efectivo», nunca «Hoy pagas»;
 *  - si el saldo a favor cubre todo: sin la línea del plazo y con «Tu saldo a
 *    favor cubre todo: tu pedido queda pagado al confirmarlo.»;
 *  - si solo cubre el anticipo de una preventa: sin la línea del plazo (hoy no
 *    hay nada que pagar), pero tampoco «cubre todo»: queda el saldo de la
 *    preventa (fix ronda 1).
 * Y el texto de debajo del botón (§4.5).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AntesDeConfirmar } from "@/app/checkout/_componentes/antes-de-confirmar";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { calcularResumen, textoBajoBoton } from "@/lib/checkout/resumen";
import type { MetodoPago } from "@/types/database";

const figura: ArticuloCarrito = {
  varianteId: "v1", slug: "s", nombre: "Figura", categoria: "Figura", emoji: "🎎", varianteDesc: null,
  precio: 650, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 5,
};

/** Preventa de $1,000 con anticipo del 30 %: hoy $300 + $200 de envío; saldo de $700 cuando llegue. */
const preventa: ArticuloCarrito = {
  ...figura, varianteId: "v2", nombre: "Preventa", precio: 1000, esPreventa: true, anticipoPct: 30, stockMax: 99,
};

function resumenDe(metodo: MetodoPago, saldoDisponible = 0, articulos: ArticuloCarrito[] = [figura]) {
  return calcularResumen({
    articulos,
    anticipos: {},
    tarifas: { estafeta: 200, fedex: 250, correos: 100 },
    tarifasDesde4: {},
    umbral: 5000,
    paqueteria: "estafeta",
    metodo,
    descuentoCupon: 0,
    saldoDisponible,
    usarSaldo: saldoDisponible > 0,
  });
}

function texto(metodo: MetodoPago, saldoDisponible = 0, articulos: ArticuloCarrito[] = [figura]): string {
  const resumen = resumenDe(metodo, saldoDisponible, articulos);
  const html = renderToStaticMarkup(
    createElement(AntesDeConfirmar, {
      resumen,
      metodo,
      paqueteria: "estafeta",
      entrega: null,
      llegada: null,
      tarifas13: "Estafeta $200.00",
      tarifas4: "Estafeta $200.00",
      importante: "",
      plazos: { transferenciaHoras: 48, contraEntregaHoras: 72, liquidarDias: 7, graciaLiquidarDias: 3 },
    }),
  );
  // Solo el texto: React parte las cadenas con comentarios entre expresiones.
  return html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
}

const CUBRE = "Tu saldo a favor cubre todo: tu pedido queda pagado al confirmarlo.";

describe("B2 T8 · «Antes de confirmar»: lo que se paga (A/H10)", () => {
  it("transferencia: «Hoy pagas» y la línea de las 48 horas", () => {
    const t = texto("transferencia_manual");
    expect(t).toContain("Hoy pagas: $850.00.");
    expect(t).toContain("Tendrás 48 horas desde que confirmes para pagar y subir tu comprobante");
    expect(t).not.toContain("Pagas al recibir");
    expect(t).not.toContain(CUBRE);
  });

  it("contra entrega: «Pagas al recibir, en efectivo» en lugar de «Hoy pagas»", () => {
    const t = texto("contra_entrega");
    expect(t).toContain("Pagas al recibir, en efectivo: $650.00.");
    expect(t).not.toContain("Hoy pagas");
    expect(t).toContain("Tu pedido quedará apartado 72 horas corridas.");
    expect(t).not.toContain("Tendrás 48 horas");
  });

  it("el saldo a favor cubre todo: sin la línea del plazo y con «Tu saldo a favor cubre todo»", () => {
    const t = texto("transferencia_manual", 1000);
    expect(t).toContain("Hoy pagas: $0.00.");
    expect(t).toContain(CUBRE);
    expect(t).not.toContain("Tendrás 48 horas");

    // Con contra entrega tampoco queda un apartado de 72 horas: el pedido ya está pagado.
    const ce = texto("contra_entrega", 1000);
    expect(ce).toContain(CUBRE);
    expect(ce).not.toContain("apartado 72 horas");
  });

  it("preventa con saldo a favor ≥ anticipo: hoy no pagas, pero el pedido no queda pagado (fix ronda 1)", () => {
    const t = texto("transferencia_manual", 1000, [preventa]);
    expect(t).toContain("Saldo cuando llegue: $700.00.");
    expect(t).toContain("Hoy pagas: $0.00.");
    // §4.2 pone «cubre todo» solo si cubre todo el pedido: aquí queda el saldo de $700.
    expect(t).not.toContain("Tu saldo a favor cubre todo");
    // Hoy no hay nada que pagar: no hay plazo para subir un comprobante.
    expect(t).not.toContain("Tendrás 48 horas");
  });
});

describe("B2 T8 · texto debajo del botón (docs/legal §4.5)", () => {
  it.each([
    ["transferencia", "transferencia_manual", 0, [figura], "Al confirmar, apartamos tus piezas y te damos los datos para pagar."],
    ["contra entrega", "contra_entrega", 0, [figura], "Al confirmar, apartamos tu pedido 72 horas."],
    ["Mercado Pago", "mercadopago", 0, [figura], "Al confirmar, te llevamos a Mercado Pago."],
    ["el saldo a favor cubre todo", "transferencia_manual", 1000, [figura], "Al confirmar, apartamos tus piezas."],
    // El saldo cubre el anticipo: la preventa queda apartada al confirmar y hoy no hay datos para pagar.
    ["el saldo a favor cubre el anticipo de una preventa", "transferencia_manual", 1000, [preventa], "Al confirmar, apartamos tus piezas."],
  ] as const)("%s", (_caso, metodo, saldo, articulos, esperado) => {
    expect(textoBajoBoton(resumenDe(metodo, saldo, [...articulos]), metodo, 72)).toBe(esperado);
  });
});

/**
 * B2 T8 · A/H10 (docs/legal §4.2): la línea de lo que se paga en «Antes de
 * confirmar» dice la verdad según el método y el saldo a favor:
 *  - transferencia: «Hoy pagas» y la línea de las 48 horas;
 *  - contra entrega: «Pagas al recibir, en efectivo», nunca «Hoy pagas»;
 *  - si el saldo a favor cubre todo: sin la línea del plazo y con «Tu saldo a
 *    favor cubre todo: tu pedido queda pagado al confirmarlo.».
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AntesDeConfirmar } from "@/app/checkout/_componentes/antes-de-confirmar";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { calcularResumen } from "@/lib/checkout/resumen";
import type { MetodoPago } from "@/types/database";

const figura: ArticuloCarrito = {
  varianteId: "v1", slug: "s", nombre: "Figura", categoria: "Figura", emoji: "🎎", varianteDesc: null,
  precio: 650, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 5,
};

function texto(metodo: MetodoPago, saldoDisponible = 0): string {
  const resumen = calcularResumen({
    articulos: [figura],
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
});

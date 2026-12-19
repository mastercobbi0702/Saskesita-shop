/**
 * D/H12 · La ficha de una preventa no promete pago contra entrega: la BD lo
 * rechaza (0040, crear_pedido) y el texto legal §3 dice que las preventas se
 * apartan por transferencia. La de contado sí lo ofrece.
 */
import { describe, expect, it } from "vitest";
import { muestraContraEntrega, textoPagoSeguro } from "@/lib/tienda/ficha-textos";

describe("textoPagoSeguro", () => {
  it("preventa: solo transferencia", () => {
    expect(textoPagoSeguro({ esPreventa: true, mpActivo: false })).toBe("transferencia");
  });

  it("preventa con Mercado Pago: transferencia o Mercado Pago", () => {
    expect(textoPagoSeguro({ esPreventa: true, mpActivo: true })).toBe("transferencia o Mercado Pago");
  });

  it("de contado: transferencia o pago contra entrega", () => {
    expect(textoPagoSeguro({ esPreventa: false, mpActivo: false })).toBe(
      "transferencia o pago contra entrega",
    );
  });

  it("de contado con Mercado Pago: tarjeta, MSI o transferencia", () => {
    expect(textoPagoSeguro({ esPreventa: false, mpActivo: true })).toBe("tarjeta, MSI o transferencia");
  });

  it("ninguna preventa menciona contra entrega", () => {
    for (const mpActivo of [false, true]) {
      expect(textoPagoSeguro({ esPreventa: true, mpActivo })).not.toMatch(/contra entrega/i);
    }
  });
});

describe("muestraContraEntrega", () => {
  it("la preventa no ofrece contra entrega", () => {
    expect(muestraContraEntrega(true)).toBe(false);
  });

  it("la de contado sí", () => {
    expect(muestraContraEntrega(false)).toBe(true);
  });
});

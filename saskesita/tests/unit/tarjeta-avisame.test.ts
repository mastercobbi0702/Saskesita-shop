/**
 * Cruce n.º 7 y S21 de la fase 4: sin aviso de privacidad (tienda apagada) no
 * existe «Avísame», así que la tarjeta agotada dice el «Agotado» de siempre,
 * igual que la ficha. Con la tienda encendida conserva la CTA «Avísame».
 * Sin jsdom: HTML estático, con el ♡ (cliente) y next/image simulados.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/tienda/BotonFavorito", () => ({ default: () => null }));
vi.mock("next/image", () => ({ default: (p: { alt: string }) => createElement("img", { alt: p.alt }) }));

import TarjetaProducto, { type Producto } from "@/components/tienda/TarjetaProducto";

const base: Producto = { id: "p1", categoria: "Figura", nombre: "Pieza QA", precio: "300.00", href: "/producto/pieza-qa" };

/** Texto de la CTA visible (el subrayado dorado al pie de la tarjeta). */
function cta(producto: Producto, avisoPrivacidadActivo?: boolean): string {
  const html = renderToStaticMarkup(createElement(TarjetaProducto, { producto, avisoPrivacidadActivo }));
  return html.match(/border-dorado[^"]*">([^<]+)</)?.[1] ?? "";
}

describe("TarjetaProducto · «Avísame» según la tienda", () => {
  it("tienda apagada: lo agotado dice «Agotado», sin prometer un aviso", () => {
    expect(cta({ ...base, agotado: true }, false)).toBe("Agotado");
    expect(cta({ ...base, preventa: true, comprable: false, motivoNoComprable: "preventa_cerrada" }, false)).toBe(
      "Agotado",
    );
  });

  it("sin el dato, la tarjeta se queda en «Agotado» (lo seguro)", () => {
    expect(cta({ ...base, agotado: true })).toBe("Agotado");
  });

  it("tienda encendida: conserva la CTA «Avísame» según el motivo", () => {
    expect(cta({ ...base, agotado: true }, true)).toBe("Avísame cuando vuelva");
    expect(cta({ ...base, preventa: true, comprable: false, motivoNoComprable: "cupo_lleno" }, true)).toBe(
      "Avísame si se libera un lugar",
    );
  });

  it("lo que se puede comprar no cambia con la tienda", () => {
    for (const activo of [false, true]) {
      expect(cta(base, activo)).toBe("Ver producto");
      expect(cta({ ...base, preventa: true }, activo)).toBe("Reservar");
    }
  });
});

/**
 * Fase 3g · recuperar «Mi pedido» (spec §4, legal §12.4): «Envíame un enlace
 * nuevo» solo con la cookie corta del enlace vencido Y la tienda activa (antes
 * del encendido ese correo sale descartado), y WhatsApp con el número de pedido
 * siempre a la vista. Sin jsdom: HTML estático, con las acciones simuladas.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  solicitarCodigoAction: vi.fn(),
  canjearCodigoAction: vi.fn(),
  reenviarEnlaceVencidoAction: vi.fn(),
}));

import { FormularioRecuperar } from "@/components/pedido/FormularioRecuperar";

const NUEVO = "Envíame un enlace nuevo al correo de mi pedido";

const html = (p: Partial<Parameters<typeof FormularioRecuperar>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(FormularioRecuperar, {
      numeroInicial: "", enlaceVencido: false, activo: true, whatsapp: "+52 744 000 1234", ...p,
    }),
  );

describe("FormularioRecuperar", () => {
  it("ofrece «Envíame un enlace nuevo» solo con enlace vencido y tienda activa", () => {
    expect(html({ enlaceVencido: true, activo: true })).toContain(NUEVO);
    expect(html({ enlaceVencido: true, activo: false })).not.toContain(NUEVO);
    expect(html({ enlaceVencido: false, activo: true })).not.toContain(NUEVO);
  });

  it("deja WhatsApp con el número de pedido a la vista aunque la tienda esté inactiva", () => {
    const h = html({ numeroInicial: "SK-01023", activo: false });
    expect(h).toContain("https://wa.me/527440001234?text=");
    expect(h).toContain(encodeURIComponent("SK-01023"));
    expect(h).toContain("Escríbenos por WhatsApp con tu número de pedido");
  });

  it("sin WhatsApp configurado no pinta un enlace muerto y trae el número precargado", () => {
    const h = html({ numeroInicial: "SK-01023", whatsapp: null });
    expect(h).not.toContain("wa.me");
    expect(h).toContain('value="SK-01023"');
  });
});

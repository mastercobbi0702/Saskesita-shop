/**
 * 3h · Tarea 5: los correos viejos (los que siguen saliendo con la bandera
 * apagada) llevan a «Mi pedido» (`/pedido/<numero>`), no a la ruta vieja
 * `/confirmacion/<numero>`, y no prometen OXXO (decisión 9).
 */
import { describe, expect, it } from "vitest";
import { correoConfirmacionPedido, correoPagoConfirmado } from "@/lib/correo/plantillas";
import type { ConfigCheckout, PedidoPublico } from "@/lib/datos/pedidos";

const pedido = {
  numero: "SK-01023",
  metodo_pago: "mercadopago",
  items: [],
  subtotal: 1000,
  envio: 50,
  a_pagar_hoy: 1050,
  saldo_posterior: 0,
} as unknown as PedidoPublico;
const config = { datosBancarios: null } as unknown as ConfigCheckout;

describe("3h · enlaces de los correos viejos", () => {
  it("«pedido registrado» enlaza a Mi pedido y no menciona OXXO", () => {
    const { html } = correoConfirmacionPedido(pedido, config);
    expect(html).toContain("/pedido/SK-01023");
    expect(html).not.toContain("/confirmacion/");
    expect(html).toContain("(tarjeta o MSI)");
    expect(html).not.toMatch(/oxxo/i);
  });
  it("«pago confirmado» enlaza a Mi pedido", () => {
    const { html } = correoPagoConfirmado("SK-01023");
    expect(html).toContain("/pedido/SK-01023");
    expect(html).not.toContain("/confirmacion/");
  });
});

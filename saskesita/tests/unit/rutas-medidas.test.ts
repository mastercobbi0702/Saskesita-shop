import { describe, expect, it } from "vitest";
import { sinRutasPrivadas } from "@/lib/medicion/rutas-medidas";

/**
 * Medición con visitas reales (S6-7): Speed Insights mide la tienda pública y
 * descarta las páginas con datos de una persona (pedido, cuenta, pago, acceso,
 * panel y la baja de «Avísame», que lleva un token en la ruta).
 */
const evento = (url: string) => ({ type: "vital" as const, url });

describe("Unit · medición con visitas reales (S6-7)", () => {
  it.each([
    "https://saskesitashop.com.mx/",
    "https://saskesitashop.com.mx/catalogo?q=sakura",
    "https://saskesitashop.com.mx/producto/figura-sakura",
    "https://saskesitashop.com.mx/carrito",
    "https://saskesitashop.com.mx/ayuda",
    "https://saskesitashop.com.mx/pedidos-especiales",
  ])("mide %s", (url) => {
    expect(sinRutasPrivadas(evento(url))).toEqual(evento(url));
  });

  it.each([
    "https://saskesitashop.com.mx/pedido/1002",
    "https://saskesitashop.com.mx/pedido/recuperar",
    "https://saskesitashop.com.mx/p/skp_abc",
    "https://saskesitashop.com.mx/cuenta",
    "https://saskesitashop.com.mx/cuenta/pedidos/1001",
    "https://saskesitashop.com.mx/panel",
    "https://saskesitashop.com.mx/panel/comprobantes",
    "https://saskesitashop.com.mx/checkout",
    "https://saskesitashop.com.mx/confirmacion/1002",
    "https://saskesitashop.com.mx/login",
    "https://saskesitashop.com.mx/registro",
    "https://saskesitashop.com.mx/verificar-2fa",
    "https://saskesitashop.com.mx/recuperar",
    "https://saskesitashop.com.mx/restablecer",
    "https://saskesitashop.com.mx/revisa-tu-correo",
    "https://saskesitashop.com.mx/avisame/baja/abc",
    "/pedido/1002",
  ])("no mide %s", (url) => {
    expect(sinRutasPrivadas(evento(url))).toBeNull();
  });
});

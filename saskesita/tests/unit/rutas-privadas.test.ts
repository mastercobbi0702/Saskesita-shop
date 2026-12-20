import { describe, expect, it } from "vitest";
import { esRutaPrivada, sinRutasPrivadas } from "@/lib/cookies/rutas-privadas";

/**
 * B6 T6 · E/P-09 y la promesa del Aviso de privacidad §7: «No medimos las
 * páginas de tu pedido, tu cuenta, el pago ni el acceso». El filtro va en el
 * `beforeSend` de `<Analytics/>` (Vercel): descarta las páginas con datos de una
 * persona (pedido, cuenta, pago, acceso, panel y las bajas de «Avísame» y del
 * boletín, que llevan un código en la ruta) y deja pasar la tienda pública.
 *
 * Mismos casos que `rutas-medidas.test.ts` de la fase 8 (Speed Insights), más
 * la baja del boletín y `/auth/callback`.
 */
const evento = (url: string) => ({ type: "pageview" as const, url });

describe("Unit · medición sin rutas privadas (E/P-09, Aviso §7)", () => {
  it.each([
    "https://saskesitashop.com.mx/",
    "https://saskesitashop.com.mx/catalogo?q=sakura",
    "https://saskesitashop.com.mx/producto/figura-sakura",
    "https://saskesitashop.com.mx/carrito",
    "https://saskesitashop.com.mx/ayuda",
    "https://saskesitashop.com.mx/pedidos-especiales",
    "https://saskesitashop.com.mx/legal/aviso-privacidad",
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
    "https://saskesitashop.com.mx/boletin/baja/00000000-0000-4000-8000-000000000000",
    "https://saskesitashop.com.mx/auth/callback?code=abc",
    "/pedido/1002",
  ])("no mide %s", (url) => {
    expect(sinRutasPrivadas(evento(url))).toBeNull();
  });

  it("si la dirección no se puede leer, no la mide", () => {
    expect(sinRutasPrivadas(evento("http://["))).toBeNull();
  });

  it("esRutaPrivada mira la ruta sin el resto de la dirección", () => {
    expect(esRutaPrivada("/pedido")).toBe(true);
    expect(esRutaPrivada("/boletin/baja/00000000-0000-4000-8000-000000000000")).toBe(
      true,
    );
    expect(esRutaPrivada("/pedidos-especiales")).toBe(false);
    expect(esRutaPrivada("/producto/x")).toBe(false);
    expect(esRutaPrivada("/")).toBe(false);
  });
});

/**
 * B6 T8 · GA4 respeta las rutas privadas (E/P-09; Aviso de privacidad §7,
 * «[SOLO SI SE ACTIVA GOOGLE ANALYTICS]»). GA4 sigue apagado en la fase 1 (D8):
 * sin `NEXT_PUBLIC_GA_MEASUREMENT_ID` no pinta nada. Con el ID, no se carga
 * hasta la primera página pública, la configuración no manda la vista de
 * página sola (`send_page_view: false`) y cada vista se manda a mano solo en
 * las rutas públicas; en las privadas se apaga con `ga-disable-<ID>`.
 *
 * Sin jsdom: HTML estático, con next/script, next/navigation y el
 * consentimiento simulados. El ID se pone antes de un `import()` dinámico
 * porque el componente lo lee al cargar el módulo.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ ruta: "/" }));

vi.mock("next/navigation", () => ({
  usePathname: () => m.ruta,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/cookies/consentimiento", () => ({
  useConsentimientoAnalitico: () => true,
}));
vi.mock("next/script", () => ({
  default: (p: { src?: string; id?: string; children?: string }) =>
    createElement("script", {
      src: p.src,
      id: p.id,
      dangerouslySetInnerHTML: p.children ? { __html: p.children } : undefined,
    }),
}));

const ID = "G-PRUEBA123";

async function pintar(ruta: string, id: string): Promise<string> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA_MEASUREMENT_ID", id);
  m.ruta = ruta;
  const { default: GoogleAnalytics } =
    await import("@/components/GoogleAnalytics");
  return renderToStaticMarkup(createElement(GoogleAnalytics));
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Unit · GoogleAnalytics (GA4) y las rutas privadas", () => {
  it("sin ID no pinta nada (GA4 apagado, D8)", async () => {
    expect(await pintar("/catalogo", "")).toBe("");
  });

  it("con ID, en una ruta privada (/pedido/SK-1) no pinta nada", async () => {
    expect(await pintar("/pedido/SK-1", ID)).toBe("");
  });

  it("con ID, en /catalogo pinta gtag y la configuración con send_page_view: false", async () => {
    const html = await pintar("/catalogo", ID);
    expect(html).toContain(
      `src="https://www.googletagmanager.com/gtag/js?id=${ID}"`,
    );
    expect(html).toMatch(
      new RegExp(`gtag\\('config', '${ID}', \\{ send_page_view: false \\}\\)`),
    );
    // La vista de página no va en la configuración: se manda a mano por ruta.
    expect(html).not.toContain("gtag('event'");
  });
});

describe("Unit · vistaDePaginaGa4 (cada cambio de ruta con GA4 cargado)", () => {
  async function cargar() {
    vi.resetModules();
    return (await import("@/components/GoogleAnalytics")).vistaDePaginaGa4;
  }

  it("ruta pública: enciende gtag y encola page_view como `arguments`", async () => {
    const vistaDePaginaGa4 = await cargar();
    const ventana: Record<string, unknown> & { dataLayer?: unknown[] } = {};
    vistaDePaginaGa4(
      ventana,
      ID,
      "/catalogo",
      "https://saskesitashop.com.mx/catalogo",
      "https://saskesitashop.com.mx/",
    );

    expect(ventana[`ga-disable-${ID}`]).toBe(false);
    expect(ventana.dataLayer).toHaveLength(1);
    const comando = ventana.dataLayer![0] as IArguments;
    // gtag.js solo entiende objetos `arguments` en la cola, no arreglos.
    expect(Object.prototype.toString.call(comando)).toBe("[object Arguments]");
    expect(Array.from(comando)).toEqual([
      "event",
      "page_view",
      {
        page_location: "https://saskesitashop.com.mx/catalogo",
        page_referrer: "https://saskesitashop.com.mx/",
      },
    ]);
  });

  // B7 T0 (4): la página de origen se fija en cada vista; una ruta privada nunca viaja como origen.
  it("page_referrer de una ruta privada sale como el sitio solo, sin la ruta ni la consulta", async () => {
    const vistaDePaginaGa4 = await cargar();
    const ventana: Record<string, unknown> & { dataLayer?: unknown[] } = {};
    vistaDePaginaGa4(
      ventana,
      ID,
      "/catalogo",
      "https://saskesitashop.com.mx/catalogo",
      "https://saskesitashop.com.mx/pedido/SK-1?t=abc",
    );
    expect(Array.from(ventana.dataLayer![0] as IArguments)[2]).toEqual({
      page_location: "https://saskesitashop.com.mx/catalogo",
      page_referrer: "https://saskesitashop.com.mx/",
    });
  });

  it("page_referrer vacío o que no se puede leer sale vacío", async () => {
    const vistaDePaginaGa4 = await cargar();
    const ventana: Record<string, unknown> & { dataLayer?: unknown[] } = {};
    vistaDePaginaGa4(ventana, ID, "/", "https://saskesitashop.com.mx/", "");
    vistaDePaginaGa4(ventana, ID, "/", "https://saskesitashop.com.mx/", "no es una dirección");
    expect(ventana.dataLayer!.map((c) => (Array.from(c as IArguments)[2] as { page_referrer: string }).page_referrer)).toEqual(["", ""]);
  });

  it("ruta privada: apaga gtag (ga-disable) y no encola nada", async () => {
    const vistaDePaginaGa4 = await cargar();
    const ventana: Record<string, unknown> & { dataLayer?: unknown[] } = {
      dataLayer: [],
    };
    vistaDePaginaGa4(
      ventana,
      ID,
      "/cuenta/pedidos/1001",
      "https://saskesitashop.com.mx/cuenta/pedidos/1001",
      "https://saskesitashop.com.mx/",
    );

    expect(ventana[`ga-disable-${ID}`]).toBe(true);
    expect(ventana.dataLayer).toEqual([]);
  });

  it("al volver a una ruta pública vuelve a encender gtag", async () => {
    const vistaDePaginaGa4 = await cargar();
    const ventana: Record<string, unknown> & { dataLayer?: unknown[] } = {};
    vistaDePaginaGa4(
      ventana,
      ID,
      "/checkout",
      "https://saskesitashop.com.mx/checkout",
      "https://saskesitashop.com.mx/carrito",
    );
    vistaDePaginaGa4(
      ventana,
      ID,
      "/",
      "https://saskesitashop.com.mx/",
      "https://saskesitashop.com.mx/checkout",
    );

    expect(ventana[`ga-disable-${ID}`]).toBe(false);
    expect(ventana.dataLayer).toHaveLength(1);
  });
});

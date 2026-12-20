/**
 * B7 T0 (4) · GA4 montado (no solo el HTML estático): el componente corre con el
 * arnés de hooks de `_arnes-react.ts` y sus efectos se ejecutan como tras pintar.
 * GA4 sigue apagado en la fase 1 (D8), pero tiene que quedar bien:
 *  - ya cargado, al pasar a una ruta privada no manda vista y apaga gtag;
 *  - cada `page_view` lleva `page_referrer` limpio: una ruta privada nunca viaja
 *    como página de origen (se manda solo el sitio, `https://…/`);
 *  - cambiar solo la consulta (`?q=…`) también es una vista, sin duplicar;
 *  - si la clienta retira el consentimiento en otra pestaña (evento `storage`,
 *    que `useConsentimientoAnalitico` ya escucha), `ga-disable-<ID>` se pone en
 *    true al momento, sin esperar a recargar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// El componente lee el ID al cargar el módulo. Va antes de los imports (vi.hoisted) y sin
// vi.resetModules: si no, el componente se quedaría con otra copia del arnés de hooks.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID = "G-PRUEBA123";
});
vi.mock("react", async (o) => ({
  ...(await o<typeof import("react")>()),
  ...(await import("./_arnes-react")).hooks,
}));
const m = vi.hoisted(() => ({ ruta: "/", consulta: "", permitido: true }));
vi.mock("next/navigation", () => ({
  usePathname: () => m.ruta,
  useSearchParams: () => new URLSearchParams(m.consulta),
}));
vi.mock("@/lib/cookies/consentimiento", () => ({
  useConsentimientoAnalitico: () => m.permitido,
}));
vi.mock("next/script", () => ({ default: () => null }));

import GoogleAnalytics from "@/components/GoogleAnalytics";
import { correrEfectos, montar, reiniciar } from "./_arnes-react";

const ID = "G-PRUEBA123";
const SITIO = "https://saskesitashop.com.mx";

type Ventana = Record<string, unknown> & { dataLayer?: unknown[]; location: { href: string } };
let ventana: Ventana;

async function cargarComponente() {
  return GoogleAnalytics;
}

/** Navega a `ruta` (con su consulta), vuelve a pintar y corre los efectos, como React. */
function ir(componente: () => unknown, ruta: string, consulta = "") {
  m.ruta = ruta;
  m.consulta = consulta;
  ventana.location.href = `${SITIO}${ruta}${consulta ? `?${consulta}` : ""}`;
  pintar(componente);
}

function pintar(componente: () => unknown) {
  montar(componente, {});
  // setState durante el render: React vuelve a pintar en seguida (el arnés, a mano).
  montar(componente, {});
  correrEfectos();
}

/** Las vistas de página encoladas, como [page_location, page_referrer]. */
const vistas = () =>
  (ventana.dataLayer ?? [])
    .map((c) => Array.from(c as IArguments))
    .filter((c) => c[0] === "event" && c[1] === "page_view")
    .map((c) => {
      const p = c[2] as { page_location: string; page_referrer: string };
      return [p.page_location, p.page_referrer];
    });

beforeEach(() => {
  reiniciar();
  m.permitido = true;
  ventana = { location: { href: `${SITIO}/` } };
  vi.stubGlobal("window", ventana);
  vi.stubGlobal("document", { referrer: "" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GoogleAnalytics montado · rutas privadas y página de origen", () => {
  it("ya cargado, al pasar a una ruta privada no manda vista y apaga gtag", async () => {
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    expect(vistas()).toEqual([[`${SITIO}/catalogo`, ""]]);
    expect(ventana[`ga-disable-${ID}`]).toBe(false);

    ir(GA, "/pedido/SK-1");
    expect(vistas()).toHaveLength(1);
    expect(ventana[`ga-disable-${ID}`]).toBe(true);
  });

  it("al volver de una ruta privada, la página de origen es solo el sitio (sin la ruta privada)", async () => {
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    ir(GA, "/cuenta/pedidos/1001");
    ir(GA, "/producto/figura");
    expect(vistas()).toEqual([
      [`${SITIO}/catalogo`, ""],
      [`${SITIO}/producto/figura`, `${SITIO}/`],
    ]);
    expect(JSON.stringify(ventana.dataLayer)).not.toContain("/cuenta/");
    expect(ventana[`ga-disable-${ID}`]).toBe(false);
  });

  it("entre páginas públicas, la página de origen es la anterior", async () => {
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    ir(GA, "/producto/figura");
    expect(vistas()[1]).toEqual([`${SITIO}/producto/figura`, `${SITIO}/catalogo`]);
  });

  it("la primera vista usa document.referrer, también limpio si era una ruta privada", async () => {
    vi.stubGlobal("document", { referrer: `${SITIO}/pedido/SK-1?t=abc` });
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    expect(vistas()).toEqual([[`${SITIO}/catalogo`, `${SITIO}/`]]);
  });

  it("una página de origen de otro sitio, pública, viaja tal cual", async () => {
    vi.stubGlobal("document", { referrer: "https://www.google.com/" });
    const GA = await cargarComponente();
    ir(GA, "/");
    expect(vistas()).toEqual([[`${SITIO}/`, "https://www.google.com/"]]);
  });
});

describe("GoogleAnalytics montado · cambios de la consulta", () => {
  it("cambiar solo la consulta manda otra vista; pintar otra vez sin cambios no la duplica", async () => {
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    ir(GA, "/catalogo", "q=sakura");
    pintar(GA);
    pintar(GA);
    expect(vistas()).toEqual([
      [`${SITIO}/catalogo`, ""],
      [`${SITIO}/catalogo?q=sakura`, `${SITIO}/catalogo`],
    ]);
  });

  it("retirar y volver a dar el consentimiento en la misma página no duplica la vista", async () => {
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    m.permitido = false;
    pintar(GA);
    m.permitido = true;
    pintar(GA);
    expect(vistas()).toHaveLength(1);
  });
});

describe("GoogleAnalytics montado · consentimiento retirado en otra pestaña", () => {
  it("ga-disable pasa a true en cuanto el consentimiento se va, sin recargar", async () => {
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    expect(ventana[`ga-disable-${ID}`]).toBe(false);

    // useConsentimientoAnalitico escucha `storage`: otra pestaña guardó «Solo esenciales».
    m.permitido = false;
    pintar(GA);
    expect(ventana[`ga-disable-${ID}`]).toBe(true);

    // Navegar sin consentimiento no manda nada ni lo vuelve a encender.
    ir(GA, "/producto/figura");
    expect(vistas()).toHaveLength(1);
    expect(ventana[`ga-disable-${ID}`]).toBe(true);
  });

  it("sin haber cargado GA4 (nunca hubo consentimiento) no toca window", async () => {
    m.permitido = false;
    const GA = await cargarComponente();
    ir(GA, "/catalogo");
    expect(ventana[`ga-disable-${ID}`]).toBeUndefined();
    expect(ventana.dataLayer).toBeUndefined();
  });
});

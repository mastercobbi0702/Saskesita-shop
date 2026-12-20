/**
 * B7 T0 (5) · El aviso de cookies reabierto desde «Preferencias de cookies» del
 * pie (B6 T5, E/P-08):
 *  - al cerrarlo, el foco vuelve al botón del pie que lo abrió (WCAG 2.4.3, orden
 *    del foco): no se pierde en el `body` al desaparecer el aviso;
 *  - la línea «Ahora: elegiste …» queda ligada al primer botón con
 *    `aria-describedby` (el lector de pantalla la lee al llegar el foco ahí);
 *  - la frase de Google Analytics es la del documento legal, en su lugar
 *    (R12: «…y Google Analytics, que usa cookies.»).
 * Sin renderer: el arnés de hooks de `_arnes-react.ts`, con `window` y
 * `localStorage` falsos.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react", async (o) => ({
  ...(await o<typeof import("react")>()),
  ...(await import("./_arnes-react")).hooks,
}));
vi.mock("next/link", () => ({ default: () => null }));

import BannerCookies, { textoAvisoCookies } from "@/components/BannerCookies";
import { abrirPreferenciasCookies, CLAVE_CONSENTIMIENTO, EVENTO_PREFERENCIAS } from "@/lib/cookies/consentimiento";
import { buscar, boton, correrEfectos, montar, pulsar, reiniciar, texto } from "./_arnes-react";

type Oyente = (e: Event) => void;
let oyentes: Map<string, Oyente[]>;
let guardado: Map<string, string>;
let recargas: number;

function pintar() {
  montar(BannerCookies, {});
  correrEfectos();
  return montar(BannerCookies, {});
}

/** Lo que hace el botón del pie: dispara el evento con él mismo como origen. */
function abrirDesdeElPie(origen: { focus: () => void }) {
  abrirPreferenciasCookies(origen as unknown as HTMLElement);
}

beforeEach(() => {
  reiniciar();
  oyentes = new Map();
  guardado = new Map();
  recargas = 0;
  vi.stubGlobal("window", {
    addEventListener: (tipo: string, f: Oyente) => oyentes.set(tipo, [...(oyentes.get(tipo) ?? []), f]),
    removeEventListener: (tipo: string, f: Oyente) =>
      oyentes.set(tipo, (oyentes.get(tipo) ?? []).filter((g) => g !== f)),
    dispatchEvent: (e: Event) => {
      for (const f of oyentes.get(e.type) ?? []) f(e);
      return true;
    },
    location: { reload: () => (recargas += 1) },
  });
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => guardado.get(k) ?? null,
    setItem: (k: string, v: string) => guardado.set(k, v),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BannerCookies · reabierto desde «Preferencias de cookies»", () => {
  it("al cerrarlo con «Aceptar», el foco vuelve al botón del pie que lo abrió", () => {
    guardado.set(CLAVE_CONSENTIMIENTO, "1");
    expect(pintar()).toBeNull();

    const pie = { focus: vi.fn() };
    abrirDesdeElPie(pie);
    const arbol = montar(BannerCookies, {});
    expect(texto(arbol)).toContain("Ahora: elegiste «Aceptar».");
    pulsar(arbol, "Aceptar");
    expect(pie.focus).toHaveBeenCalledTimes(1);
    expect(recargas).toBe(0);
    expect(montar(BannerCookies, {})).toBeNull();
  });

  it("al cerrarlo con «Solo esenciales» sin retirar un «Aceptar» también vuelve el foco", () => {
    guardado.set(CLAVE_CONSENTIMIENTO, "esenciales");
    pintar();
    const pie = { focus: vi.fn() };
    abrirDesdeElPie(pie);
    pulsar(montar(BannerCookies, {}), "Solo esenciales");
    expect(pie.focus).toHaveBeenCalledTimes(1);
    expect(recargas).toBe(0);
  });

  it("retirar un «Aceptar» recarga la página (el foco se queda con la recarga)", () => {
    guardado.set(CLAVE_CONSENTIMIENTO, "1");
    pintar();
    const pie = { focus: vi.fn() };
    abrirDesdeElPie(pie);
    pulsar(montar(BannerCookies, {}), "Solo esenciales");
    expect(recargas).toBe(1);
  });

  it("«Ahora: elegiste …» queda ligada al primer botón con aria-describedby", () => {
    guardado.set(CLAVE_CONSENTIMIENTO, "esenciales");
    pintar();
    abrirDesdeElPie({ focus: vi.fn() });
    const arbol = montar(BannerCookies, {});
    const [ahora] = buscar(arbol, (n) => n.type === "p" && texto(n).startsWith("Ahora: elegiste"));
    expect(ahora?.props?.id).toEqual(expect.any(String));
    const primero = boton(arbol, "Solo esenciales");
    expect(primero?.props?.["aria-describedby"]).toBe(ahora!.props!.id);
    // El segundo botón no la repite.
    expect(boton(arbol, "Aceptar")?.props?.["aria-describedby"]).toBeUndefined();
  });

  it("la primera vez (sin decisión ni botón del pie) no hay «Ahora» ni aria-describedby, y cerrar no mueve el foco", () => {
    const arbol = pintar();
    expect(texto(arbol)).not.toContain("Ahora: elegiste");
    expect(boton(arbol, "Solo esenciales")?.props?.["aria-describedby"]).toBeUndefined();
    expect(() => pulsar(arbol, "Aceptar")).not.toThrow();
    expect(guardado.get(CLAVE_CONSENTIMIENTO)).toBe("1");
  });

  it("el evento del pie lleva su botón como origen", () => {
    const vistos: Event[] = [];
    window.addEventListener(EVENTO_PREFERENCIAS, (e) => vistos.push(e));
    const pie = { focus: vi.fn() };
    abrirDesdeElPie(pie);
    expect((vistos[0] as CustomEvent<{ origen: unknown }>).detail.origen).toBe(pie);
  });
});

describe("BannerCookies · el texto del aviso (documento legal, «Aviso de cookies»)", () => {
  it("sin Google Analytics: el texto propuesto, sin «y velocidad» hasta el #107", () => {
    expect(textoAvisoCookies(false)).toBe(
      "Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel para mejorar la tienda.",
    );
  });

  it("con Google Analytics: «…y Google Analytics, que usa cookies.» tal cual, en su lugar", () => {
    expect(textoAvisoCookies(true)).toBe(
      "Usamos lo necesario para que la tienda funcione. Si aceptas, también medimos visitas con Vercel y Google Analytics, que usa cookies.",
    );
  });
});

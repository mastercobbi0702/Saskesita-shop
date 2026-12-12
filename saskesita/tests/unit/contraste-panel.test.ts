/**
 * 3k · Tarea 17 · Contraste AA (SC 1.4.3, ≥ 4.5:1) del texto de las insignias de
 * estado del listado de Productos y de «Pedido en preventa» en el detalle del
 * pedido. Los colores salen de los tokens de globals.css, no se copian aquí.
 */
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BadgeEstadoProducto } from "@/app/panel/_componentes/etiquetas";

const css = readFileSync("src/app/globals.css", "utf8");
const token = (nombre: string) => css.match(new RegExp(`--${nombre}:\\s*(#[0-9a-fA-F]{6})`))?.[1];

/** Clase de Tailwind → «#rrggbb» (token del tema o color literal). `rosa-suave/50` sobre blanco se mezcla. */
function color(clase: string): string {
  const literal = clase.match(/^(?:text|bg)-\[(#[0-9a-fA-F]{6})\]$/);
  if (literal) return literal[1];
  const [, nombre, opacidad] = clase.match(/^(?:text|bg)-([a-z-]+?)(?:\/(\d+))?$/) ?? [];
  const hex = token(nombre) ?? "";
  expect(hex, `token de ${clase}`).toMatch(/^#/);
  if (!opacidad) return hex;
  const t = Number(opacidad) / 100;
  const mezcla = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * t + 255 * (1 - t)));
  return `#${mezcla.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

const luz = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const razon = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** Contraste del texto de un fragmento de HTML (primera clase text-* sobre la primera bg-*). */
function contrasteDe(clases: string): number {
  const lista = clases.split(/\s+/);
  const texto = lista.find((c) => c.startsWith("text-") && !/^text-(xs|sm|base|lg)$/.test(c));
  const fondo = lista.find((c) => c.startsWith("bg-"));
  return razon(color(texto!), color(fondo ?? "bg-white"));
}

const clasesDe = (html: string) => html.match(/class="([^"]+)"/)![1];

describe("insignias de estado de Productos (3i n.º 8)", () => {
  const ESTADOS = ["activo", "borrador", "inactivo"] as const;

  it.each(ESTADOS)("«%s» pasa 4.5:1", (estado) => {
    const html = renderToStaticMarkup(createElement(BadgeEstadoProducto, { estado }));
    expect(contrasteDe(clasesDe(html))).toBeGreaterThanOrEqual(4.5);
  });

  it("«Preventa» pasa 4.5:1", () => {
    const html = renderToStaticMarkup(createElement(BadgeEstadoProducto, { estado: "activo", esPreventa: true }));
    expect(contrasteDe(clasesDe(html))).toBeGreaterThanOrEqual(4.5);
  });
});

describe("«Pedido en preventa» del detalle (3i n.º 8)", () => {
  it("el texto de la tarjeta rosa pasa 4.5:1", () => {
    const fuente = readFileSync("src/app/panel/pedidos/[id]/page.tsx", "utf8");
    const tarjeta = fuente.match(/className="([^"]*bg-rosa-suave[^"]*)">\s*<p className="([^"]*)">🌸 Pedido en preventa/);
    expect(tarjeta, "tarjeta «Pedido en preventa»").toBeTruthy();
    const fondo = tarjeta![1].split(/\s+/).find((c) => c.startsWith("bg-rosa-suave"))!;
    const texto = tarjeta![2].split(/\s+/).find((c) => c.startsWith("text-"))!;
    expect(razon(color(texto), color(fondo))).toBeGreaterThanOrEqual(4.5);
  });
});

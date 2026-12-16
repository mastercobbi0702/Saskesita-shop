/**
 * Sección 3 §3 · reglas del catálogo de movimiento en globals.css:
 * - toda animación `sk-*` vive en `prefers-reduced-motion: no-preference`;
 * - keyframes solo con transform u opacity;
 * - solo la marquesina (tiene pausa) y el brillo de carga se repiten sin fin;
 * - lo decorativo dura 5 s o menos en total (decisión 14, WCAG 2.2.2).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { propiedadesNoPermitidas } from "../../scripts/perf/keyframes.mjs";

const css = fs
  .readFileSync(path.resolve(process.cwd(), "src/app/globals.css"), "utf8")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** Cuerpos de cada `@media (prefers-reduced-motion: no-preference) { … }`. */
function bloquesMovimiento(texto: string): string[] {
  const cuerpos: string[] = [];
  const re = /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{/g;
  let m;
  while ((m = re.exec(texto))) {
    let i = re.lastIndex;
    let nivel = 1;
    while (i < texto.length && nivel > 0) {
      if (texto[i] === "{") nivel++;
      else if (texto[i] === "}") nivel--;
      i++;
    }
    cuerpos.push(texto.slice(re.lastIndex, i - 1));
    re.lastIndex = i;
  }
  return cuerpos;
}

const dentro = bloquesMovimiento(css).join("\n");
const fuera = bloquesMovimiento(css).reduce((t, b) => t.replace(b, ""), css);
const SIN_FIN = new Set(["sk-marquesina", "sk-brillo"]);
const POR_SCROLL = new Set(["sk-aparece"]);

/** animation: <nombre> <duración> <curva> [<retraso>] <repeticiones> [<relleno>] */
function totalSegundos(valor: string): number {
  const tokens = valor.trim().split(/\s+/);
  const tiempos = tokens
    .filter((t) => /^[\d.]+m?s$/.test(t))
    .map((t) => (t.endsWith("ms") ? Number(t.slice(0, -2)) / 1000 : Number(t.slice(0, -1))));
  const repeticiones = Number(tokens.find((t) => /^\d+(\.\d+)?$/.test(t)) ?? "1");
  return (tiempos[0] ?? 0) * repeticiones + (tiempos[1] ?? 0);
}

describe("catálogo de movimiento (Sección 3 §3)", () => {
  it("hay piezas sk-* y viven en el bloque de movimiento permitido", () => {
    expect(dentro).toMatch(/animation\s*:\s*sk-/);
    expect(fuera).not.toMatch(/animation(-name)?\s*:[^;]*\bsk-/);
  });

  it("los @keyframes solo animan transform u opacity", () => {
    expect(propiedadesNoPermitidas(css)).toEqual([]);
  });

  it("solo la marquesina y el brillo de carga se repiten sin fin", () => {
    const infinitas = [...dentro.matchAll(/animation\s*:\s*(sk-[\w-]+)[^;]*\binfinite\b/g)].map((m) => m[1]);
    expect(new Set(infinitas)).toEqual(SIN_FIN);
  });

  it("cada animación decorativa termina en 5 s o menos", () => {
    const decorativas = [...dentro.matchAll(/animation\s*:\s*(sk-[\w-]+)\s+([^;]+);/g)].filter(
      ([, nombre]) => !SIN_FIN.has(nombre) && !POR_SCROLL.has(nombre),
    );
    expect(decorativas.length).toBeGreaterThan(8);
    for (const [, nombre, resto] of decorativas)
      expect(totalSegundos(resto), nombre).toBeLessThanOrEqual(5);
  });

  it("el latido se pausa con :hover y :focus-visible, sin reiniciarse (decisión 14)", () => {
    const regla = /\.sk-late:hover::after[^{]*\{([^}]*)\}/.exec(dentro)?.[1] ?? "";
    expect(regla).toMatch(/animation-play-state\s*:\s*paused/);
    // `animation: none` crearía otra animación de 5 s al quitar el cursor.
    expect(regla).not.toMatch(/animation\s*:/);
  });
});

// ── Contraste del texto que queda sobre el fondo que respira (WCAG 1.4.3) ──────
// axe lo marca «incomplete» con `filter: blur`, así que se calcula con los colores
// mezclados: cada mancha (color + opacidad) sobre cada superficie donde vive
// (héroe: degradado rosa-suave → crema → beige; «Mi pedido»: rosa-suave).
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const token = (n: string) => hex(new RegExp(`--${n}:\\s*(#[0-9a-f]{6})`, "i").exec(css)![1]);
const luz = (c: number[]) => {
  const f = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const contraste = (a: number[], b: number[]) => {
  const [claro, oscuro] = [luz(a), luz(b)].sort((x, y) => y - x);
  return (claro + 0.05) / (oscuro + 0.05);
};
const mezcla = (c: number[], base: number[], opacidad: number) => c.map((v, i) => v * opacidad + base[i] * (1 - opacidad));

describe("fondo que respira (contraste del texto encima)", () => {
  const opacidad = Number(/\.sk-respira__mancha\s*\{[^}]*opacity:\s*([\d.]+)/.exec(css)?.[1]);
  const manchas = [...css.matchAll(/\.sk-respira__mancha:nth-child\(\d\)\s*\{[^}]*background:\s*(#[0-9a-f]{6})/gi)].map((m) =>
    hex(m[1]),
  );

  it("hay tres manchas con color y opacidad", () => {
    expect(opacidad).toBeGreaterThan(0);
    expect(manchas).toHaveLength(3);
  });

  it("el texto de la tienda mantiene ≥ 4.5:1 sobre cada mancha y superficie", () => {
    for (const superficie of ["rosa-suave", "crema", "beige"])
      for (const texto of ["gris", "rosa-osc", "dorado-osc", "tinta"])
        for (const mancha of manchas)
          expect(
            contraste(token(texto), mezcla(mancha, token(superficie), opacidad)),
            `${texto} sobre ${superficie} con mancha`,
          ).toBeGreaterThanOrEqual(4.5);
  });
});

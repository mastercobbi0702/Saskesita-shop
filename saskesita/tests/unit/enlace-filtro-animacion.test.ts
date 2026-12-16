import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Decisión 14: las animaciones se detienen solas (≤ 5 s). El punto de
 * «navegando» de EnlaceFiltro no puede ser un bucle infinito: con un arranque
 * en frío la navegación pasa de 5 s. Su regla vive en globals.css y solo
 * anima opacidad (E9), con «movimiento permitido».
 */
const fuente = (ruta: string) => readFileSync(fileURLToPath(new URL(ruta, import.meta.url)), "utf8");

describe("EnlaceFiltro · animación del punto pendiente", () => {
  it("el punto no usa un bucle infinito (animate-pulse)", () => {
    expect(fuente("../../src/components/tienda/EnlaceFiltro.tsx")).not.toMatch(/animate-pulse|infinite/);
  });

  it("palpita 2 veces de 2 s (4 s), solo con movimiento permitido y solo opacidad", () => {
    const css = fuente("../../src/app/globals.css");
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\[data-pendiente\]\s*\{\s*animation: punto-pendiente 2s ease-in-out 2;/,
    );
    expect(css).toMatch(/@keyframes punto-pendiente\s*\{\s*50%\s*\{\s*opacity: 0\.35;\s*\}\s*\}/);
  });
});

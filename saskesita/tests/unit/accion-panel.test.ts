/**
 * 3i · Clases de los controles del panel: el campo no puede quitarse el foco
 * visible (accesibilidad AA). El anillo lo pone la regla global de globals.css.
 */
import { describe, expect, it } from "vitest";
import { CLASES } from "@/app/panel/_componentes/accion-panel";

describe("CLASES del panel", () => {
  it("el campo conserva el anillo de foco global (sin outline-none)", () => {
    expect(CLASES.campo).not.toMatch(/outline-none/);
    expect(CLASES.campo).toMatch(/focus:border-rosa-vivo/);
  });

  it("ningún control del panel se quita el foco visible", () => {
    for (const [nombre, clase] of Object.entries(CLASES)) {
      expect(clase, nombre).not.toMatch(/outline-none/);
    }
  });
});

/**
 * 3i · Clases de los controles del panel: el campo no puede quitarse el foco
 * visible (accesibilidad AA). El anillo lo pone la regla global de globals.css.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

// Sin renderer en el proyecto unit: React se reduce a un arnés mínimo para
// ejercitar el hook como función (la transición corre su callback al instante).
const arnes = vi.hoisted(() => ({
  error: null as string | null,
  trabajo: Promise.resolve() as Promise<unknown>,
  pedir: vi.fn<(c: unknown) => Promise<boolean>>(),
  confirmNativo: vi.fn(() => true),
}));
// El diálogo es un componente de React: aquí solo importa lo que `ejecutar` hace con su respuesta.
vi.mock("@/app/panel/_componentes/confirmacion", () => ({ pedirConfirmacion: arnes.pedir }));
vi.mock("react", () => ({
  useState: (v: string | null) => [
    arnes.error ?? v,
    (n: string | null) => {
      arnes.error = n;
    },
  ],
  useTransition: () => [
    false,
    (fn: () => Promise<void>) => {
      arnes.trabajo = fn();
    },
  ],
}));

import { CLASES, useAccionPanel } from "@/app/panel/_componentes/accion-panel";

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

describe("useAccionPanel.ejecutar", () => {
  const reload = vi.fn();
  vi.stubGlobal("window", { confirm: arnes.confirmNativo, location: { reload } });
  afterEach(() => {
    arnes.error = null;
    reload.mockClear();
    arnes.pedir.mockReset();
  });

  it("si la Server Action rechaza (origen ajeno o red caída) muestra el mensaje y no lanza", async () => {
    const { ejecutar } = useAccionPanel();
    ejecutar(() => Promise.reject(new Error("Origen no permitido")));
    await expect(arnes.trabajo).resolves.toBeUndefined();
    expect(arnes.error).toMatch(/No pudimos completar la acción/);
    expect(reload).not.toHaveBeenCalled();
  });

  it("si devuelve ok recarga; si devuelve error lo muestra", async () => {
    const { ejecutar } = useAccionPanel();
    ejecutar(async () => ({ ok: false, error: "Ya no aplica." }));
    await arnes.trabajo;
    expect(arnes.error).toBe("Ya no aplica.");
    ejecutar(async () => ({ ok: true }));
    await arnes.trabajo;
    expect(reload).toHaveBeenCalledOnce();
  });

  it("con confirmación (texto u objeto): si vuelve no corre la acción; si acepta, sí, y nunca usa el confirm del navegador", async () => {
    const { ejecutar } = useAccionPanel();
    const accion = vi.fn(async () => ({ ok: true }));
    arnes.pedir.mockResolvedValueOnce(false);
    ejecutar(accion, { texto: "A la clienta le llega un correo." });
    await new Promise((r) => setTimeout(r, 0));
    expect(accion).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    arnes.pedir.mockResolvedValueOnce(true);
    ejecutar(accion, "¿Seguro?");
    await vi.waitFor(() => expect(accion).toHaveBeenCalledOnce());
    await arnes.trabajo;
    expect(reload).toHaveBeenCalledOnce();
    expect(arnes.pedir).toHaveBeenLastCalledWith("¿Seguro?");
    expect(arnes.confirmNativo).not.toHaveBeenCalled();
  });
});

/**
 * B7-bis T3 (CAT-03/15) · «Reintentar» de los límites de error vuelve a pedir la página al servidor.
 * Desde Next 16.3 la prop estable es `retry` (refresca y redibuja); `unstable_retry` ya no llega, y
 * con `reset` solo se redibuja la misma respuesta con el error: el botón no hacía nada útil.
 * Sin DOM: se llama al componente y se toma el `onClick` del botón del árbol que devuelve.
 */
import type { ReactElement, ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), useEffect: () => {} }));
vi.mock("@/components/tienda/MascotaTrasCarga", () => ({ default: () => null }));

type Boton = ReactElement<{ children?: ReactNode; onClick: () => void }>;

/** El primer <button> del árbol. */
function boton(nodo: ReactNode): Boton | null {
  if (!nodo || typeof nodo !== "object") return null;
  if (Array.isArray(nodo)) {
    for (const n of nodo) {
      const b = boton(n);
      if (b) return b;
    }
    return null;
  }
  const el = nodo as ReactElement<{ children?: ReactNode }>;
  if (el.type === "button") return el as Boton;
  return boton(el.props?.children);
}

type Limite = (props: { error: Error; reset: () => void; retry: () => void }) => ReactNode;

const LIMITES: [string, () => Promise<{ default: unknown }>][] = [
  ["el de la tienda", () => import("@/app/(tienda)/error")],
  ["el de segmento", () => import("@/app/error")],
  ["el global", () => import("@/app/global-error")],
];

describe("«Reintentar» de los límites de error", () => {
  for (const [nombre, cargar] of LIMITES) {
    it(`${nombre} vuelve a pedir la página (retry), no solo redibuja el error (reset)`, async () => {
      const Limite = (await cargar()).default as Limite;
      const retry = vi.fn();
      const reset = vi.fn();
      const b = boton(Limite({ error: new Error("falla de prueba"), reset, retry }));
      expect(b?.props.children).toBe("Reintentar");
      b!.props.onClick();
      expect(retry).toHaveBeenCalledTimes(1);
      expect(reset).not.toHaveBeenCalled();
    });
  }
});

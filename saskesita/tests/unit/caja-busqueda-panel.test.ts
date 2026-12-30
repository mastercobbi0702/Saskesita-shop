/**
 * Parte 1 (0051) · La caja «Buscar pedido o clienta» de la cabecera del panel: un formulario GET a
 * /panel/buscar que funciona sin JavaScript, con su etiqueta. El layout la pone FUERA de <main id="contenido">
 * (las pruebas del catálogo buscan su propio role="search" dentro de #contenido) y solo para quien tiene el
 * permiso «pedidos» (administradora y auxiliar; el almacén no).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ obtenerUsuarioAdmin: vi.fn() }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
// Los contadores del menú: reembolsos por transferir (`compensaciones`) y «Mensajes» (`conversaciones`).
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: async () => ({ count: 0 }), not: async () => ({ count: 0 }) }) }),
  }),
}));
vi.mock("@/lib/datos/alertas-panel", () => ({
  leerAlertasPanel: async () => ({ ok: true, alertas: [], porRevisar: 0 }),
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/app/panel/_componentes/nav-panel", () => ({ NavPanel: () => null }));
vi.mock("@/app/panel/_componentes/barra-inferior", () => ({ BarraInferior: () => null }));
vi.mock("@/app/panel/_componentes/refrescar-al-volver", () => ({ RefrescarAlVolver: () => null }));
vi.mock("@/app/panel/_componentes/boton-cerrar-sesion", () => ({ BotonCerrarSesion: () => null }));

import LayoutPanel from "@/app/panel/layout";
import { CajaBusqueda } from "@/app/panel/_componentes/caja-busqueda";

/** Dónde está la caja en el árbol que devuelve el layout: fuera de <main id="contenido">, dentro, o no está. */
function dondeEstaLaCaja(nodo: unknown, enMain = false): "fuera" | "dentro" | null {
  if (Array.isArray(nodo)) {
    for (const n of nodo) {
      const r = dondeEstaLaCaja(n, enMain);
      if (r) return r;
    }
    return null;
  }
  if (!nodo || typeof nodo !== "object") return null;
  const n = nodo as { type?: unknown; props?: { id?: string; children?: unknown } };
  if (n.type === CajaBusqueda) return enMain ? "dentro" : "fuera";
  return dondeEstaLaCaja(n.props?.children, enMain || (n.type === "main" && n.props?.id === "contenido"));
}

async function layoutDe(rol: "administradora" | "auxiliar" | "almacen"): Promise<unknown> {
  m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol, nombre: "QA" });
  return LayoutPanel({ children: null });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("caja de búsqueda del panel", () => {
  it("es un formulario GET a /panel/buscar con el campo q, su etiqueta y el botón «Buscar»", () => {
    const h = renderToStaticMarkup(createElement(CajaBusqueda));
    for (const t of [
      'method="get"',
      'action="/panel/buscar"',
      'role="search"',
      'aria-label="Buscar pedido o clienta"',
      '<label for="buscar-panel" class="sr-only">Buscar pedido o clienta</label>',
      'id="buscar-panel"',
      'name="q"',
      'type="search"',
      'maxLength="200"',
      'autoComplete="off"',
      'placeholder="Número de pedido, correo, nombre o teléfono"',
      ">Buscar</button>",
    ])
      expect(h.toLowerCase(), t).toContain(t.toLowerCase());
  });

  it("el layout la pone fuera de #contenido para la administradora y la auxiliar, y no para el almacén", async () => {
    expect(dondeEstaLaCaja(await layoutDe("administradora"))).toBe("fuera");
    expect(dondeEstaLaCaja(await layoutDe("auxiliar"))).toBe("fuera");
    expect(dondeEstaLaCaja(await layoutDe("almacen"))).toBeNull();
  });
});

/**
 * 3k · Tarea 17 (3i n.º 6): el banner de alertas del panel. Si la lectura falla
 * lo dice (no lo calla); sin alertas no pinta nada; y almacén, que no revisa
 * cobros, ni siquiera consulta `alertas_panel` (respondería ROL_INSUFICIENTE).
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  obtenerUsuarioAdmin: vi.fn(),
  leerAlertasPanel: vi.fn(),
}));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
// El contador de reembolsos por transferir (solo la administradora) lee `compensaciones` con `.eq(…)`; el de
// «Mensajes» (administradora y auxiliar), `conversaciones` con `.not(…)` (chat, diseño 5.2).
const sinLeer = vi.hoisted(() => ({ tablas: [] as string[], count: 4 as number | null, error: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (tabla: string) => {
      sinLeer.tablas.push(tabla);
      return {
        select: () => ({
          eq: async () => ({ count: 0, error: null }),
          not: async () => ({ count: sinLeer.count, error: sinLeer.error }),
        }),
      };
    },
  }),
}));
vi.mock("@/lib/datos/alertas-panel", () => ({ leerAlertasPanel: m.leerAlertasPanel }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/app/panel/_componentes/nav-panel", () => ({ NavPanel: () => null }));
vi.mock("@/app/panel/_componentes/barra-inferior", () => ({ BarraInferior: () => null }));
vi.mock("@/app/panel/_componentes/refrescar-al-volver", () => ({ RefrescarAlVolver: () => null }));
vi.mock("@/app/panel/_componentes/boton-cerrar-sesion", () => ({ BotonCerrarSesion: () => null }));

import LayoutPanel, { generateMetadata } from "@/app/panel/layout";
import { BannerAlertas } from "@/app/panel/_componentes/banner-alertas";
import type { GrupoMenu } from "@/lib/panel/menu";

const html = (lectura: Parameters<typeof BannerAlertas>[0]["lectura"]) =>
  renderToStaticMarkup(createElement(BannerAlertas, { lectura }));

/** ¿Hay un BannerAlertas en el árbol que devuelve el layout? */
function hayBanner(nodo: unknown): boolean {
  if (Array.isArray(nodo)) return nodo.some(hayBanner);
  if (!nodo || typeof nodo !== "object") return false;
  const n = nodo as { type?: unknown; props?: { children?: unknown } };
  return n.type === BannerAlertas || hayBanner(n.props?.children);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("BannerAlertas", () => {
  it("si la lectura falla lo dice, con role=status", () => {
    const h = html({ ok: false });
    expect(h).toContain("No se pudieron revisar las alertas de los procesos");
    expect(h).toContain('role="status"');
  });

  it("sin alertas no pinta nada", () => {
    expect(html({ ok: true, alertas: [], porRevisar: 3 })).toBe("");
  });

  it("con alertas, un role=alert con una línea por clave", () => {
    const h = html({
      ok: true,
      porRevisar: 0,
      alertas: [
        { clave: "corrida_fallida", texto: "Un proceso falló", nivel: "rojo" },
        { clave: "revisiones_24h", texto: "Hay revisiones de más de 24 h", nivel: "rojo" },
      ],
    });
    expect(h).toContain('role="alert"');
    expect(h).toContain('data-clave="corrida_fallida"');
    expect(h).toContain("Hay revisiones de más de 24 h");
  });
});

describe("layout del panel · rama de almacén", () => {
  const lectura = {
    ok: true as const,
    porRevisar: 2,
    alertas: [{ clave: "corrida_fallida", texto: "Un proceso falló", nivel: "rojo" as const }],
  };

  it("almacén: no consulta alertas_panel, sin banner ni contador en el título", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol: "almacen", nombre: "A" });
    m.leerAlertasPanel.mockResolvedValue(lectura);
    expect(hayBanner(await LayoutPanel({ children: null }))).toBe(false);
    expect(await generateMetadata()).toEqual({ title: "Panel · Saskesita" });
    expect(m.leerAlertasPanel).not.toHaveBeenCalled();
  });

  it("administradora: sí lo consulta, pinta el banner y el contador sale en el título", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol: "administradora", nombre: "A" });
    m.leerAlertasPanel.mockResolvedValue(lectura);
    expect(hayBanner(await LayoutPanel({ children: null }))).toBe(true);
    expect(await generateMetadata()).toEqual({ title: "(2) Panel · Saskesita" });
  });

  it("administradora con la lectura caída: el banner sigue en el árbol (para decir que falló) y el título no cuenta", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol: "auxiliar", nombre: "A" });
    m.leerAlertasPanel.mockResolvedValue({ ok: false });
    expect(hayBanner(await LayoutPanel({ children: null }))).toBe(true);
    expect(await generateMetadata()).toEqual({ title: "Panel · Saskesita" });
  });
});

describe("layout del panel · el contador «Mensajes» (chat, diseño 5.2; D29)", () => {
  /** Los grupos que el layout le pasa a NavPanel. */
  function gruposDelMenu(nodo: unknown): GrupoMenu[] | null {
    if (Array.isArray(nodo)) {
      for (const n of nodo) {
        const r = gruposDelMenu(n);
        if (r) return r;
      }
      return null;
    }
    if (!nodo || typeof nodo !== "object") return null;
    const n = nodo as { props?: { grupos?: GrupoMenu[]; children?: unknown } };
    return n.props?.grupos ?? gruposDelMenu(n.props?.children);
  }
  async function mensajesDe(rol: "administradora" | "auxiliar" | "almacen") {
    m.obtenerUsuarioAdmin.mockResolvedValue({ activo: true, rol, nombre: "A" });
    const grupos = gruposDelMenu(await LayoutPanel({ children: null })) ?? [];
    return grupos.flatMap((g) => g.enlaces).find((e) => e.etiqueta === "Mensajes");
  }

  beforeEach(() => {
    sinLeer.tablas.length = 0;
    sinLeer.count = 4;
    sinLeer.error = null;
    m.leerAlertasPanel.mockResolvedValue({ ok: true, alertas: [], porRevisar: 0 });
  });

  it("la administradora y la auxiliar ven cuántas conversaciones tienen mensajes sin leer", async () => {
    for (const rol of ["administradora", "auxiliar"] as const) {
      sinLeer.tablas.length = 0;
      expect(await mensajesDe(rol), rol).toMatchObject({ href: "/panel/mensajes", contador: 4, leyenda: "sin leer" });
      expect(sinLeer.tablas, rol).toContain("conversaciones");
    }
  });

  it("si la lectura falla, el contador vale 0 (como el de por transferir)", async () => {
    sinLeer.count = null;
    sinLeer.error = { message: "timeout" };
    expect(await mensajesDe("auxiliar")).toMatchObject({ contador: 0 });
  });

  it("el almacén no tiene «Mensajes» ni consulta las conversaciones", async () => {
    expect(await mensajesDe("almacen")).toBeUndefined();
    expect(sinLeer.tablas).not.toContain("conversaciones");
  });
});

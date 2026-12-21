/**
 * B7-bis T1 (5; FX-07/3) · la página de Reportes:
 *  (a) si un reporte no se pudo leer (null), su bloque lo dice con role="alert", como «Ventas por
 *      mes»; nunca un $0.00 o un 0 falso;
 *  (b) «Total vendido», «Devuelto» y «Neto», con «Productos · Envío · Reclamaciones» al pie del neto.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/roles", () => ({ requiereRol: vi.fn(async () => ({ activo: true })) }));
const r = vi.hoisted(() => ({
  ventas: null as unknown,
  productos: null as unknown,
  pedidos: null as unknown,
  clientes: null as unknown,
  porMes: null as unknown,
}));
vi.mock("@/lib/datos/reportes-admin", () => ({
  UMBRAL_STOCK_BAJO: 3,
  reporteVentas: async () => r.ventas,
  reporteProductos: async () => r.productos,
  reportePedidos: async () => r.pedidos,
  reporteClientes: async () => r.clientes,
  ventasPorMes: async () => r.porMes,
}));

const { default: PaginaReportes } = await import("@/app/panel/reportes/page");
const { ESPERADO_FX07 } = await import("../helpers/reportes-fx07");

const html = async () => renderToStaticMarkup(await PaginaReportes());
const alerta = (t: string) => `<p role="alert" class="text-sm text-rojo">${t}</p>`;

beforeEach(() => {
  r.ventas = r.productos = r.pedidos = r.clientes = r.porMes = null;
});

describe("Reportes · un bloque que no se pudo leer lo dice (B7-bis T1, 5a)", () => {
  it("cada bloque con su aviso y ningún $0.00 ni conteo falso", async () => {
    const h = await html();
    expect(h).toContain(alerta("No se pudieron cargar las ventas. Recarga la página."));
    expect(h).toContain(alerta("No se pudieron cargar las ventas por mes. Recarga la página."));
    expect(h).toContain(alerta("No se pudieron cargar los productos. Recarga la página."));
    expect(h).toContain(alerta("No se pudieron cargar los pedidos. Recarga la página."));
    expect(h).toContain(alerta("No se pudieron cargar los clientes. Recarga la página."));
    expect(h).not.toContain("$0.00");
    expect(h).not.toContain("Total vendido");
    expect(h).not.toContain("productos en el catálogo");
    expect(h).not.toContain("pedidos en total");
  });
});

describe("Reportes · «Total vendido», «Devuelto» y «Neto» cuadran (B7-bis T1, 5b)", () => {
  it("total = neto + devuelto; el neto lleva productos, envío y reclamaciones al pie", async () => {
    r.ventas = ESPERADO_FX07;
    const h = await html();
    expect(h).toContain("Total vendido");
    expect(h).toContain("$4,639.50");
    expect(h).toContain("Devuelto");
    expect(h).toContain("$1,637.77");
    expect(h).toContain("Neto");
    expect(h).toContain("$3,001.73");
    expect(h).toContain("Productos $2,801.74 · Envío $249.99 · Reclamaciones −$50.00");
    expect(h).toContain("$750.43");
  });

  it("sin reclamaciones, el pie del neto es solo productos y envío", async () => {
    r.ventas = { ...ESPERADO_FX07, reclamaciones: 0, neto: 3051.73 };
    const h = await html();
    expect(h).toContain("Productos $2,801.74 · Envío $249.99</p>");
  });
});

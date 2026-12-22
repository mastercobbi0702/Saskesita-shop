/**
 * B7-bis T1 (5; FX-07/3) · la página de Reportes:
 *  (a) si un reporte no se pudo leer (null), su bloque lo dice con role="alert", como «Ventas por
 *      mes»; nunca un $0.00 o un 0 falso;
 *  (b) «Total vendido» (lo que sigue vendido) con «Productos · Envío · Reclamaciones» al pie, y
 *      «Devuelto» aparte, que no se suma al total (revisión de T1).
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
    // La tarjeta (el subtítulo sí nombra «Total vendido»).
    expect(h).not.toContain(">Total vendido</p>");
    expect(h).not.toContain("productos en el catálogo");
    expect(h).not.toContain("pedidos en total");
  });
});

describe("Reportes · «Total vendido» y «Devuelto» aparte (B7-bis T1, 5b; revisión de T1)", () => {
  it("el total lleva productos, envío y reclamaciones al pie; lo devuelto va aparte y no se suma", async () => {
    r.ventas = ESPERADO_FX07;
    const h = await html();
    expect(h).toContain("Total vendido");
    expect(h).toContain("$3,001.73");
    expect(h).toContain("Productos $2,801.74 · Envío $249.99 · Reclamaciones −$50.00");
    expect(h).toContain("Devuelto");
    expect(h).toContain("$2,777.77");
    // Revisión de T1 (ronda 2): ESTADOS_DEVUELTO también cuenta lo que falta transferir o elegir.
    expect(h).toContain(">Devuelto o por devolver</p>");
    expect(h).toContain("Reembolsos y saldo a favor de cualquier pedido, ya dados o pendientes; no se suma al total");
    expect(h).toContain("$750.43");
    // Ya no hay «Neto» ni «Total vendido» = neto + devuelto, que sumaba lo que nunca se vendió.
    expect(h).not.toContain("Neto más lo devuelto");
    expect(h).not.toContain(">Neto</p>");
    // El subtítulo ya no dice que «Devuelto» es solo de pedidos pagados, enviados y entregados.
    expect(h).toContain(
      "«Total vendido» es lo que sigue vendido de los pedidos pagados, enviados y entregados: productos con el descuento del cupón y envío, ya sin lo devuelto. «Devuelto o por devolver» es el dinero de cancelaciones y devoluciones de cualquier pedido, también anticipos de preventas, que ya se les regresó a las clientas o que falta regresarles (por transferir o mientras eligen cómo); va aparte y no se suma al total.",
    );
  });

  it("sin reclamaciones, el pie del total es solo productos y envío", async () => {
    r.ventas = { ...ESPERADO_FX07, reclamaciones: 0, totalVendido: 3051.73 };
    const h = await html();
    expect(h).toContain("Productos $2,801.74 · Envío $249.99</p>");
  });
});

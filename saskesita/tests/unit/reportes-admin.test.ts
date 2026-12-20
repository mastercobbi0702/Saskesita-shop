/**
 * B7 T6 (Panel 14, Faltantes 11; decisión M7) · Reportes del panel:
 *  - el top de productos cuenta solo lo vendido: fuera los pedidos cancelados
 *    (también los vencidos, que quedan cancelados por el plazo), los que siguen
 *    sin pagar y los renglones cancelados;
 *  - «Total vendido» separa «Productos» y «Envío», al centavo;
 *  - las lecturas van por páginas de 1000 con `.range()`: PostgREST corta cada
 *    respuesta en `max_rows` (1000) sin avisar, y con más de 1000 renglones las
 *    cifras salían cortas.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EstadoPedido } from "@/types/database";

// Cliente falso con el corte de PostgREST: cada respuesta trae a lo más 1000 filas.
const MAX_ROWS = 1000;
const datos: Record<string, Record<string, unknown>[]> = {};
const rangos: Record<string, [number, number][]> = {};

function clienteFalso() {
  return {
    from(tabla: string) {
      let rango: [number, number] | null = null;
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => {
          const filas = datos[tabla] ?? [];
          const [desde, hasta] = rango ?? [0, filas.length - 1];
          const pagina = filas.slice(desde, Math.min(hasta + 1, desde + MAX_ROWS));
          return Promise.resolve({ data: pagina, error: null }).then(ok, ko);
        },
        range: (desde: number, hasta: number) => {
          rango = [desde, hasta];
          (rangos[tabla] ??= []).push([desde, hasta]);
          return q;
        },
      };
      // Los filtros los aplica la base; aquí no importan (las funciones puras vuelven a filtrar).
      for (const m of ["select", "order", "in", "eq", "neq", "is", "not"]) q[m] = () => q;
      return q;
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => clienteFalso() }));

const { agregarTopProductos, agregarVentas, reporteProductos, reporteVentas } = await import(
  "@/lib/datos/reportes-admin"
);

beforeEach(() => {
  for (const k of Object.keys(datos)) delete datos[k];
  for (const k of Object.keys(rangos)) delete rangos[k];
});

const renglon = (producto_nombre: string, cantidad: number, estado: EstadoPedido, cancelado_en: string | null = null) => ({
  producto_nombre,
  cantidad,
  cancelado_en,
  pedidos: { estado },
});

describe("agregarTopProductos", () => {
  it("cuenta solo lo vendido: fuera cancelados (y vencidos), sin pagar, anticipos y renglones cancelados", () => {
    const top = agregarTopProductos([
      renglon("Gojo", 2, "pagado"),
      renglon("Gojo", 1, "entregado"),
      renglon("Gojo", 9, "cancelado"), // cancelado, o vencido por el plazo
      renglon("Gojo", 9, "pendiente_pago"), // sin pagar
      renglon("Gojo", 9, "por_validar"), // comprobante sin revisar
      renglon("Gojo", 9, "preventa_anticipo"), // solo el anticipo: todavía no se vende
      renglon("Gojo", 9, "en_preparacion", "2026-12-01T10:00:00Z"), // renglón cancelado de un pedido vivo
      renglon("Nezuko", 4, "en_preparacion"),
      renglon("Nezuko", 1, "enviado"),
      renglon("Nezuko", 1, "en_reparto"),
      renglon("Totoro", 9, "cancelado"),
    ]);
    expect(top).toEqual([
      { nombre: "Nezuko", unidades: 6 },
      { nombre: "Gojo", unidades: 3 },
    ]);
  });

  it("deja los 5 primeros, con el empate en orden alfabético", () => {
    const top = agregarTopProductos(
      ["F", "E", "D", "C", "B", "A"].map((n) => renglon(n, n === "F" ? 3 : 1, "pagado")),
    );
    expect(top).toEqual([
      { nombre: "F", unidades: 3 },
      { nombre: "A", unidades: 1 },
      { nombre: "B", unidades: 1 },
      { nombre: "C", unidades: 1 },
      { nombre: "D", unidades: 1 },
    ]);
  });
});

describe("agregarVentas", () => {
  it("«Total vendido» separa productos y envío, al centavo", () => {
    const v = agregarVentas([
      { estado: "pagado", total: 1199.99, envio_costo: 200 },
      { estado: "entregado", total: "350.10", envio_costo: "0.00" }, // numeric llega como texto
      { estado: "enviado", total: 0.3, envio_costo: 0.1 },
      { estado: "cancelado", total: 999, envio_costo: 99 },
      { estado: "pendiente_pago", total: 999, envio_costo: 99 },
    ]);
    expect(v).toEqual({
      totalVendido: 1550.39,
      productos: 1350.29,
      envio: 200.1,
      numPedidos: 3,
      ticketPromedio: 516.80,
    });
    expect(Math.round((v.productos + v.envio) * 100)).toBe(Math.round(v.totalVendido * 100));
  });

  it("sin ventas, todo en 0", () => {
    expect(agregarVentas([])).toEqual({ totalVendido: 0, productos: 0, envio: 0, numPedidos: 0, ticketPromedio: 0 });
  });
});

describe("lecturas por páginas de 1000", () => {
  it("con 2345 pedidos vendidos, «Total vendido» los cuenta todos", async () => {
    datos.pedidos = Array.from({ length: 2345 }, (_, i) => ({
      estado: "entregado",
      total: 100.5 + (i % 3),
      envio_costo: i % 2 === 0 ? 0 : 100,
    }));
    const v = await reporteVentas();
    expect(v.numPedidos).toBe(2345);
    const esperado = datos.pedidos.reduce((s, p) => s + Math.round(Number(p.total) * 100), 0) / 100;
    expect(v.totalVendido).toBe(esperado);
    expect(v.envio).toBe(1172 * 100);
    expect(rangos.pedidos.slice(0, 3)).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("con 2345 renglones vendidos, el top suma todas sus piezas", async () => {
    datos.productos = [];
    datos.inventario = [];
    datos.pedido_items = Array.from({ length: 2345 }, (_, i) => renglon(i % 5 === 0 ? "Gojo" : "Nezuko", 1, "pagado"));
    const r = await reporteProductos();
    expect(r.topProductos).toEqual([
      { nombre: "Nezuko", unidades: 1876 },
      { nombre: "Gojo", unidades: 469 },
    ]);
    expect(rangos.pedido_items.length).toBeGreaterThanOrEqual(3);
  });

  it("con más de 1000 productos y variantes, cuenta todos los estados y todas las piezas", async () => {
    datos.productos = Array.from({ length: 1500 }, (_, i) => ({ estado: i < 1200 ? "activo" : "borrador" }));
    datos.inventario = Array.from({ length: 1500 }, (_, i) => ({ stock_actual: i < 10 ? 1 : 5 }));
    datos.pedido_items = [];
    const r = await reporteProductos();
    expect(r.totalProductos).toBe(1500);
    expect(r.productosPorEstado).toEqual({ activo: 1200, borrador: 300, inactivo: 0 });
    expect(r.piezasTotales).toBe(10 * 1 + 1490 * 5);
    expect(r.variantesStockBajo).toBe(10);
  });
});

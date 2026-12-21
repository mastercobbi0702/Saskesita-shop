/**
 * B7 T6 (Panel 14, Faltantes 11; decisión M7) · Reportes del panel:
 *  - el top de productos cuenta solo lo vendido: fuera los pedidos cancelados
 *    (también los vencidos, que quedan cancelados por el plazo), los que siguen
 *    sin pagar y los renglones cancelados;
 *  - «Total vendido» separa «Productos» y «Envío», al centavo;
 *  - B7-bis T1 (5; FX-07/3): «Productos» = renglones vivos con el cupón descontado (como el top y
 *    «Ventas por mes»); «Total vendido» = productos + envío − reclamaciones; lo devuelto va aparte y
 *    no se suma (cancelar un pedido que nunca se vendió no mueve el total); si una vuelta falla, el
 *    reporte es null (la página lo dice), nunca $0.00;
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
/** B7-bis T1 (5a): la tabla cuya vuelta `n` (desde 0) falla. */
const fallas: Record<string, number> = {};

function clienteFalso() {
  return {
    from(tabla: string) {
      let rango: [number, number] | null = null;
      const q: Record<string, unknown> = {
        then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => {
          const filas = datos[tabla] ?? [];
          if (fallas[tabla] !== undefined && (rangos[tabla]?.length ?? 1) - 1 === fallas[tabla])
            return Promise.resolve({ data: null, error: { message: "se cayó la conexión" } }).then(ok, ko);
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

const { agregarTopProductos, agregarVentas, reporteClientes, reportePedidos, reporteProductos, reporteVentas } =
  await import("@/lib/datos/reportes-admin");
const { ESPERADO_FX07, PEDIDOS_FX07, filasFx07 } = await import("../helpers/reportes-fx07");

beforeEach(() => {
  for (const k of Object.keys(datos)) delete datos[k];
  for (const k of Object.keys(rangos)) delete rangos[k];
  for (const k of Object.keys(fallas)) delete fallas[k];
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

describe("agregarVentas (B7-bis T1, 5; FX-07/3): las cifras cuadran entre sí y con el dinero", () => {
  it("al centavo: cupón, renglón cancelado, preventa y devolución; total vendido = productos + envío − reclamaciones", () => {
    const f = filasFx07();
    const v = agregarVentas(f.pedidos, f.renglones, f.compensaciones);
    expect(v).toEqual(ESPERADO_FX07);
    const c = (n: number) => Math.round(n * 100);
    expect(c(v.productos) + c(v.envio) - c(v.reclamaciones)).toBe(c(v.totalVendido));
  });

  // Revisión de T1: antes «Total vendido» = neto + devuelto, y lo devuelto contaba de CUALQUIER pedido.
  // Cancelar una preventa en preventa_anticipo (su anticipo de vuelta) o un pedido en por_validar con el
  // pago recibido subía «Total vendido» sin ninguna venta. Lo devuelto va aparte y no se suma.
  it("cancelar un pedido que nunca se vendió no mueve «Total vendido»: solo «Devuelto» (F, G y H)", () => {
    const nunca = new Set(PEDIDOS_FX07.filter((p) => p.nuncaVendido).map((p) => p.clave));
    expect([...nunca]).toEqual(["F", "G", "H"]);
    const todas = filasFx07();
    const sin = {
      pedidos: todas.pedidos.filter((p) => !nunca.has(p.id)),
      renglones: todas.renglones.filter((r) => !nunca.has(r.pedido_id)),
      compensaciones: todas.compensaciones.filter((k) => !nunca.has(k.pedido_id)),
    };
    const antes = agregarVentas(sin.pedidos, sin.renglones, sin.compensaciones);
    const despues = agregarVentas(todas.pedidos, todas.renglones, todas.compensaciones);
    expect(despues.totalVendido).toBe(antes.totalVendido);
    expect({ ...despues, devuelto: 0 }).toEqual({ ...antes, devuelto: 0 });
    // El anticipo de F ($500) y el pago de G ($640) sí están en «Devuelto»; la pena de H, en ninguna.
    expect(Math.round(despues.devuelto * 100) - Math.round(antes.devuelto * 100)).toBe(114_000);
  });

  it("solo lo devuelto, sin ventas: «Total vendido» en $0.00 y «Devuelto» con su monto", () => {
    const v = agregarVentas(
      [{ id: "f", estado: "cancelado", subtotal: 1000, descuento: 0, envio_costo: 0 }],
      [],
      [{ pedido_id: "f", causa: "proveedor", estado: "por_transferir", monto_de_pago: 500, monto_de_saldo: 0 }],
    );
    expect(v).toMatchObject({ totalVendido: 0, devuelto: 500, productos: 0, envio: 0, numPedidos: 0, ticketPromedio: 0 });
  });

  it("«Productos» son los renglones vivos con el cupón ya descontado (antes: total − envío, con los cancelados)", () => {
    const v = agregarVentas(
      [{ id: "p", estado: "pagado", subtotal: "1050.00", descuento: "105.00", envio_costo: "0" }],
      [
        { pedido_id: "p", es_preventa: false, precio_unitario: "250.00", cantidad: 1, cancelado_en: null },
        { pedido_id: "p", es_preventa: true, precio_unitario: "800.00", cantidad: 1, cancelado_en: "2026-12-01T10:00:00Z" },
      ],
      [],
    );
    expect(v.productos).toBe(225);
  });

  it("sin ventas, todo en 0", () => {
    expect(agregarVentas([], [], [])).toEqual({
      totalVendido: 0,
      devuelto: 0,
      productos: 0,
      envio: 0,
      reclamaciones: 0,
      numPedidos: 0,
      ticketPromedio: 0,
    });
  });
});

describe("si una vuelta falla, el reporte es null, nunca $0.00 ni una suma a medias (B7-bis T1, 5a)", () => {
  it("ventas: falla la segunda vuelta de los renglones", async () => {
    datos.pedidos = [{ id: "p", estado: "pagado", subtotal: 100, descuento: 0, envio_costo: 0 }];
    datos.pedido_items = Array.from({ length: 1500 }, () => ({
      pedido_id: "p", es_preventa: false, precio_unitario: 1, cantidad: 1, cancelado_en: null,
    }));
    datos.compensaciones = [];
    fallas.pedido_items = 1;
    expect(await reporteVentas()).toBeNull();
  });

  it("ventas: fallan las compensaciones", async () => {
    datos.pedidos = [];
    datos.pedido_items = [];
    fallas.compensaciones = 0;
    expect(await reporteVentas()).toBeNull();
  });

  it("productos, pedidos y clientes", async () => {
    datos.productos = [];
    datos.inventario = [];
    datos.pedido_items = [];
    fallas.inventario = 0;
    expect(await reporteProductos()).toBeNull();
    fallas.pedidos = 0;
    expect(await reportePedidos()).toBeNull();
    datos.clientes = [];
    fallas.clientes = 0;
    expect(await reporteClientes()).toBeNull();
  });
});

describe("lecturas por páginas de 1000", () => {
  it("con 2345 pedidos vendidos, «Total vendido» los cuenta todos", async () => {
    datos.pedidos = Array.from({ length: 2345 }, (_, i) => ({
      id: `p${i}`,
      estado: "entregado",
      subtotal: 100.5 + (i % 3),
      descuento: 0,
      envio_costo: i % 2 === 0 ? 0 : 100,
    }));
    datos.pedido_items = datos.pedidos.map((p) => ({
      pedido_id: p.id, es_preventa: false, precio_unitario: p.subtotal, cantidad: 1, cancelado_en: null,
    }));
    datos.compensaciones = [];
    const v = (await reporteVentas())!;
    expect(v.numPedidos).toBe(2345);
    const esperado = datos.pedidos.reduce((s, p) => s + Math.round(Number(p.subtotal) * 100), 0) / 100;
    expect(v.productos).toBe(esperado);
    expect(v.envio).toBe(1172 * 100);
    expect(rangos.pedidos.slice(0, 3)).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(rangos.pedido_items.length).toBeGreaterThanOrEqual(3);
  });

  it("con 2345 renglones vendidos, el top suma todas sus piezas", async () => {
    datos.productos = [];
    datos.inventario = [];
    datos.pedido_items = Array.from({ length: 2345 }, (_, i) => renglon(i % 5 === 0 ? "Gojo" : "Nezuko", 1, "pagado"));
    const r = (await reporteProductos())!;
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
    const r = (await reporteProductos())!;
    expect(r.totalProductos).toBe(1500);
    expect(r.productosPorEstado).toEqual({ activo: 1200, borrador: 300, inactivo: 0 });
    expect(r.piezasTotales).toBe(10 * 1 + 1490 * 5);
    expect(r.variantesStockBajo).toBe(10);
  });
});

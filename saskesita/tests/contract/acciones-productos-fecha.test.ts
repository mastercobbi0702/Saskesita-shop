/**
 * B5 T3 · B/PV-02 (T&C 6.1) · Lo que la prueba de integración no alcanza a
 * provocar: la carrera (entre el conteo y el guardado entra un pedido y el
 * candado de la BD, `trg_productos_fecha_con_pedidos`, responde
 * FECHA_CON_PEDIDOS) y la lectura fallida del conteo. Sin BD: la sesión de la
 * administradora es una cadena falsa de supabase-js.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  updateTag: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  createClient: vi.fn(),
  contarPreventasAbiertas: vi.fn(),
  contarPreventasPorLlegar: vi.fn(),
  actualizaciones: [] as string[],
}));

vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/datos/productos-admin", () => ({
  contarPreventasAbiertas: m.contarPreventasAbiertas,
  contarPreventasPorLlegar: m.contarPreventasPorLlegar,
}));

import { actualizarProductoAction, type ProductoInput } from "@/lib/datos/acciones-productos";
import { mensajeDeError } from "@/lib/errores/codigos";
import { ERROR_ACTIVAR_PREVENTA_CANCELADA } from "@/lib/productos/validar";

const FECHA = "2027-03-01";
const PREVIO = { estado: "activo", es_preventa: true, fecha_estimada_llegada: FECHA, preventa_cancelada_en: null };
/** El producto guardado que lee la acción (B6 T10, 7: una prueba lo cambia). */
let previo: Record<string, unknown> = PREVIO;

/** Lee `productos` (el estado previo) y, al actualizar, responde `errorUpdate`. */
function sesionFalsa(errorUpdate: { message: string; code?: string } | null) {
  const from = (tabla: string) => {
    let actualiza = false;
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in", "single", "maybeSingle"]) q[k] = () => q;
    q.update = () => {
      actualiza = true;
      m.actualizaciones.push(tabla);
      return q;
    };
    q.then = (ok: (r: unknown) => unknown) =>
      ok(actualiza ? { data: null, error: errorUpdate } : { data: tabla === "productos" ? previo : [], error: null });
    return q;
  };
  return { from, rpc: vi.fn(async () => ({ data: null, error: null })) };
}

const DATOS: ProductoInput = {
  nombre: "Figura en preventa",
  slug: "figura-en-preventa",
  descripcion: null,
  clasificacion: { fabricanteId: null, franquiciaId: null, escala: null, alturaCm: null, material: null },
  atributos: [],
  categoriaId: null,
  precioBase: 900,
  estado: "activo",
  esPreventa: true,
  anticipoPct: 30,
  anticipoMinimoMonto: null,
  fechaEstimadaLlegada: "2027-04-15",
  paisOrigen: "Japón",
  imagenes: [],
  variantes: [{ id: "v1", talla: null, color: null, sku: null, precioOverride: null, stock: 1, stockOriginal: 1, detallesEmpaque: null }],
};

beforeEach(() => {
  for (const f of [m.updateTag, m.obtenerUsuarioAdmin, m.createClient, m.contarPreventasAbiertas, m.contarPreventasPorLlegar]) {
    f.mockReset();
  }
  m.actualizaciones.length = 0;
  previo = PREVIO;
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
  m.contarPreventasAbiertas.mockResolvedValue(0);
});

describe("B5 T3 · actualizarProductoAction y el candado de la fecha", () => {
  it("carrera: el conteo no vio pedidos pero la BD responde FECHA_CON_PEDIDOS → el mensaje que manda a Preventas", async () => {
    m.createClient.mockResolvedValue(sesionFalsa({ message: "FECHA_CON_PEDIDOS", code: "P0001" }));
    m.contarPreventasPorLlegar.mockResolvedValue(0);

    const r = await actualizarProductoAction("p1", DATOS);

    expect(r).toEqual({ ok: false, error: mensajeDeError("FECHA_CON_PEDIDOS") });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  // B6 T10 (7): la preventa cancelada con piezas por llegar no tiene «Cambiar fecha y avisar».
  it("activar una preventa cancelada con la fecha vencida da su propio mensaje y no guarda nada", async () => {
    const vencida = "2026-01-15";
    previo = { estado: "inactivo", es_preventa: true, fecha_estimada_llegada: vencida, preventa_cancelada_en: "2026-01-10T18:00:00Z" };
    m.createClient.mockResolvedValue(sesionFalsa(null));
    m.contarPreventasPorLlegar.mockResolvedValue(1);

    const r = await actualizarProductoAction("p1", { ...DATOS, fechaEstimadaLlegada: vencida });

    expect(r).toEqual({ ok: false, error: ERROR_ACTIVAR_PREVENTA_CANCELADA });
    expect(m.actualizaciones).toEqual([]);
  });

  it("si no se puede leer el conteo de pedidos por llegar, no guarda nada", async () => {
    m.createClient.mockResolvedValue(sesionFalsa(null));
    m.contarPreventasPorLlegar.mockResolvedValue(null);

    const r = await actualizarProductoAction("p1", DATOS);

    expect(r.ok).toBe(false);
    expect(r.ok === false && r.error).toMatch(/pedidos por llegar/);
    expect(m.actualizaciones).toEqual([]);
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

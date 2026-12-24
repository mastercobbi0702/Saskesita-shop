/**
 * D2 (decisión del usuario, 2026-12-23) · La acción de guardar del panel rechaza dos variantes del
 * mismo producto con la misma talla y el mismo color (sin mayúsculas, sin acentos y sin espacios de
 * sobra; el vacío cuenta como un valor), en el alta y en la edición, y no escribe nada. El formulario
 * lo avisa antes de enviar; aquí se prueba el servidor, que no confía en él. Sin BD: la sesión de la
 * administradora es una cadena falsa de supabase-js que anota cada escritura.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  updateTag: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  createClient: vi.fn(),
  contarPreventasAbiertas: vi.fn(),
  contarPreventasPorLlegar: vi.fn(),
  /** «tabla.método» de cada insert, update, delete o rpc que se intentó. */
  escrituras: [] as string[],
}));

vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/datos/productos-admin", () => ({
  contarPreventasAbiertas: m.contarPreventasAbiertas,
  contarPreventasPorLlegar: m.contarPreventasPorLlegar,
}));

import {
  actualizarProductoAction,
  crearProductoAction,
  type ProductoInput,
  type VarianteInput,
} from "@/lib/datos/acciones-productos";

/** Cada consulta responde una fila de su tabla; las escrituras quedan anotadas. */
function sesionFalsa(filas: Record<string, Record<string, unknown>>) {
  const from = (tabla: string) => {
    let una = false;
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in"]) q[k] = () => q;
    for (const k of ["insert", "update", "delete"]) {
      q[k] = () => {
        m.escrituras.push(`${tabla}.${k}`);
        return q;
      };
    }
    q.single = q.maybeSingle = () => {
      una = true;
      return q;
    };
    q.then = (ok: (r: unknown) => unknown) => ok({ data: una ? filas[tabla] : [filas[tabla]], error: null });
    return q;
  };
  const rpc = async (nombre: string) => {
    m.escrituras.push(`rpc.${nombre}`);
    return { data: null, error: null };
  };
  return { from, rpc };
}

const REPETIDA = "Ya hay una variante con esa talla y ese color.";

const variante = (talla: string | null, color: string | null, sku: string): VarianteInput => ({
  talla,
  color,
  sku,
  precioOverride: null,
  stock: 1,
  detallesEmpaque: null,
});

const DATOS: ProductoInput = {
  nombre: "Playera de prueba",
  slug: "",
  descripcion: null,
  clasificacion: { fabricanteId: null, franquiciaId: null, escala: null, alturaCm: null, material: null },
  atributos: [],
  categoriaId: null,
  precioBase: 300,
  estado: "borrador",
  esPreventa: false,
  anticipoPct: null,
  anticipoMinimoMonto: null,
  fechaEstimadaLlegada: null,
  paisOrigen: "Japón",
  imagenes: [],
  variantes: [variante("Chica", "Rosa", "PLA-1"), variante(" chica", "ROSA ", "PLA-2")],
};

beforeEach(() => {
  for (const f of Object.values(m)) if (typeof f === "function") f.mockReset();
  m.escrituras.length = 0;
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
  m.createClient.mockResolvedValue(
    sesionFalsa({ productos: { id: "p1", estado: "borrador", es_preventa: false }, variantes: { id: "v1" }, inventario: {} }),
  );
  m.contarPreventasAbiertas.mockResolvedValue(0);
  m.contarPreventasPorLlegar.mockResolvedValue(0);
});

describe("D2 · la acción de guardar no deja dos variantes con la misma talla y el mismo color", () => {
  it("alta: devuelve el aviso y no crea nada; con otra talla sí crea", async () => {
    expect(await crearProductoAction(DATOS)).toEqual({ ok: false, error: REPETIDA });
    expect(m.escrituras).toEqual([]);
    expect(m.updateTag).not.toHaveBeenCalled();

    const otraTalla = { ...DATOS, variantes: [DATOS.variantes[0], variante("Grande", "Rosa", "PLA-2")] };
    expect(await crearProductoAction(otraTalla)).toEqual({ ok: true, id: "p1" });
    expect(m.escrituras).toContain("variantes.insert");
  });

  it("edición: una variante nueva igual a una que ya está no se guarda y no toca nada", async () => {
    const editado: ProductoInput = {
      ...DATOS,
      variantes: [{ ...variante(null, "Negro", "PLA-1"), id: "v1", stockOriginal: 1 }, variante("", " negro", "PLA-2")],
    };
    expect(await actualizarProductoAction("p1", editado)).toEqual({ ok: false, error: REPETIDA });
    expect(m.escrituras).toEqual([]);
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

/**
 * B2 T13 (CAT-06/8, R10) · Alta y edición de productos del panel: al guardar
 * invalidan `productos` con `updateTag` (en una Server Action, `"max"` servía
 * la ficha vieja una vez más). Si no se guarda, no tocan la caché. Sin BD: la
 * sesión de la administradora es una cadena falsa de supabase-js.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  updateTag: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  createClient: vi.fn(),
  contarPreventasAbiertas: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/datos/productos-admin", () => ({ contarPreventasAbiertas: m.contarPreventasAbiertas }));

import {
  actualizarProductoAction,
  crearProductoAction,
  type ProductoInput,
} from "@/lib/datos/acciones-productos";

/**
 * Cadena falsa: cada método devuelve la misma consulta y, al esperarla,
 * responde la fila de su tabla (`single`/`maybeSingle`) o una lista con ella.
 */
function sesionFalsa(filas: Record<string, Record<string, unknown>>) {
  const from = (tabla: string) => {
    let una = false;
    const q: Record<string, unknown> = {};
    for (const k of ["select", "insert", "update", "delete", "eq", "in"]) q[k] = () => q;
    q.single = q.maybeSingle = () => {
      una = true;
      return q;
    };
    q.then = (ok: (r: unknown) => unknown) => ok({ data: una ? filas[tabla] : [filas[tabla]], error: null });
    return q;
  };
  return { from, rpc: vi.fn(async () => ({ data: null, error: null })) };
}

const DATOS: ProductoInput = {
  nombre: "Figura de prueba",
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
  variantes: [{ talla: null, color: null, sku: null, precioOverride: null, stock: 1, detallesEmpaque: null }],
};

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
  m.createClient.mockResolvedValue(
    sesionFalsa({ productos: { id: "p1", estado: "borrador" }, variantes: { id: "v1" }, inventario: {} }),
  );
  m.contarPreventasAbiertas.mockResolvedValue(0);
});

describe("B2 T13 · crearProductoAction y la caché del catálogo", () => {
  it("creado: invalida productos con updateTag", async () => {
    expect(await crearProductoAction(DATOS)).toEqual({ ok: true, id: "p1" });
    expect(m.updateTag).toHaveBeenCalledTimes(1);
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("sin permiso o con datos inválidos: no toca la caché", async () => {
    expect(await crearProductoAction({ ...DATOS, nombre: " " })).toMatchObject({ ok: false });
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Aux", rol: "auxiliar", activo: true });
    expect(await crearProductoAction(DATOS)).toEqual({ ok: false, error: "No autorizado." });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

describe("B2 T13 · actualizarProductoAction y la caché del catálogo", () => {
  const EDITADO: ProductoInput = {
    ...DATOS,
    nombre: "Figura de prueba (editada)",
    variantes: [{ ...DATOS.variantes[0], id: "v1", stockOriginal: 1 }],
  };

  it("guardado: invalida productos con updateTag", async () => {
    expect(await actualizarProductoAction("p1", EDITADO)).toEqual({ ok: true });
    expect(m.updateTag).toHaveBeenCalledTimes(1);
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("con preventas abiertas no pasa a contado y no toca la caché", async () => {
    m.contarPreventasAbiertas.mockResolvedValue(2);
    expect(await actualizarProductoAction("p1", EDITADO)).toMatchObject({ ok: false });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

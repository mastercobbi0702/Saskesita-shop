/**
 * B7-bis T3 · F10/5 (área 1 de la matriz): las acciones del panel que arman el catálogo
 * (productos, categorías, cupones, portada y etiquetas de Series y Fabricantes) rechazan a quien
 * no es la administradora activa: la auxiliar, el almacén, una administradora dada de baja y quien
 * no es del personal. Ninguna llega a la base ni toca la caché. Las RLS de la base vuelven a
 * revisarlo (defensa en profundidad); aquí se prueba la primera puerta. Sin BD.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  updateTag: vi.fn(),
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag, revalidateTag: m.revalidateTag }));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
vi.mock("@/lib/datos/productos-admin", () => ({ contarPreventasAbiertas: vi.fn() }));

import { actualizarProductoAction, crearProductoAction, type ProductoInput } from "@/lib/datos/acciones-productos";
import {
  actualizarCategoriaAction,
  crearCategoriaAction,
  eliminarCategoriaAction,
  type CategoriaInput,
} from "@/lib/datos/acciones-categorias";
import {
  actualizarCuponAction,
  crearCuponAction,
  eliminarCuponAction,
  type CuponInput,
} from "@/lib/datos/acciones-cupones";
import { destacarProductoAction } from "@/lib/datos/acciones-portada";
import { guardarConfigAction } from "@/lib/datos/acciones-config";
import { eliminarEtiquetaAction, guardarEtiquetaAction } from "@/lib/datos/acciones-etiquetas";

const PRODUCTO = {
  nombre: "Figura de prueba",
  slug: "figura-de-prueba",
  descripcion: "",
  precioBase: 500,
  estado: "borrador",
  esPreventa: false,
  imagenes: [],
  paisOrigen: "Japón",
  variantes: [],
} as unknown as ProductoInput;
const CATEGORIA: CategoriaInput = { nombre: "Figuras", slug: "figuras", icono: null, orden: 1, activo: true };
const CUPON = { codigo: "HOLA10", tipo: "porcentaje", valor: 10, activo: true } as unknown as CuponInput;
const ETIQUETA = { nombre: "Serie de prueba", slug: "serie-de-prueba" } as never;

const NO_AUTORIZADO = { ok: false, error: "No autorizado." };
const SIN_PERMISO = { ok: false, error: "No tienes permiso para esta acción." };

/** Cada acción del catálogo con su rechazo. */
const ACCIONES: [string, () => Promise<unknown>, unknown][] = [
  ["crearProductoAction", () => crearProductoAction(PRODUCTO), NO_AUTORIZADO],
  ["actualizarProductoAction", () => actualizarProductoAction("p1", PRODUCTO), NO_AUTORIZADO],
  ["crearCategoriaAction", () => crearCategoriaAction(CATEGORIA), NO_AUTORIZADO],
  ["actualizarCategoriaAction", () => actualizarCategoriaAction("c1", CATEGORIA), NO_AUTORIZADO],
  ["eliminarCategoriaAction", () => eliminarCategoriaAction("c1"), NO_AUTORIZADO],
  ["crearCuponAction", () => crearCuponAction(CUPON), NO_AUTORIZADO],
  ["actualizarCuponAction", () => actualizarCuponAction("k1", CUPON), NO_AUTORIZADO],
  ["eliminarCuponAction", () => eliminarCuponAction("k1"), NO_AUTORIZADO],
  ["destacarProductoAction", () => destacarProductoAction("p1"), SIN_PERMISO],
  [
    "guardarConfigAction · marquesina",
    () => guardarConfigAction("portada", { marquesina: [{ texto: "Hola", inicio_en: null, fin_en: null }] }),
    SIN_PERMISO,
  ],
  ["guardarEtiquetaAction · series", () => guardarEtiquetaAction("franquicias", null, ETIQUETA), NO_AUTORIZADO],
  ["guardarEtiquetaAction · fabricantes", () => guardarEtiquetaAction("fabricantes", "f1", ETIQUETA), NO_AUTORIZADO],
  ["eliminarEtiquetaAction · series", () => eliminarEtiquetaAction("franquicias", "s1"), NO_AUTORIZADO],
  ["eliminarEtiquetaAction · fabricantes", () => eliminarEtiquetaAction("fabricantes", "f1"), NO_AUTORIZADO],
];

/** Quién pide la acción: lo que devuelve obtenerUsuarioAdmin. */
const QUIENES: [string, unknown][] = [
  ["la auxiliar", { nombre: "Aux", rol: "auxiliar", activo: true }],
  ["el almacén", { nombre: "Alma", rol: "almacen", activo: true }],
  ["una administradora dada de baja", { nombre: "Ex", rol: "administradora", activo: false }],
  ["quien no es del personal (clienta o sin sesión)", null],
];

beforeEach(() => {
  vi.clearAllMocks();
  // Si una acción llegara a la base, esta cadena lo delata en `createClient`.
  m.createClient.mockImplementation(async () => {
    throw new Error("la acción llegó a la base sin permiso");
  });
  m.crearClienteAdmin.mockImplementation(() => {
    throw new Error("la acción usó el cliente de servicio sin permiso");
  });
});

describe.each(QUIENES)("acciones del catálogo · %s", (_quien, usuario) => {
  it.each(ACCIONES)("%s la rechaza sin tocar la base ni la caché", async (_nombre, accion, rechazo) => {
    m.obtenerUsuarioAdmin.mockResolvedValue(usuario);
    expect(await accion()).toEqual(rechazo);
    expect(m.createClient).not.toHaveBeenCalled();
    expect(m.crearClienteAdmin).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
    expect(m.revalidateTag).not.toHaveBeenCalled();
  });
});

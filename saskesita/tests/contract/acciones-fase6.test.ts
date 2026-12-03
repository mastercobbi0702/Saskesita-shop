/**
 * Fase 6 · contrato de las acciones de «Portada» (marquesina en
 * guardarConfigAction y destacarProductoAction) y de «Mostrar agotados»
 * (Tarea 10): lista blanca, validación, permisos y etiquetas de caché. Sin BD.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  crearClienteAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  revalidateTag: vi.fn(),
  after: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("next/cache", () => ({ revalidateTag: m.revalidateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import { guardarConfigAction } from "@/lib/datos/acciones-config";
import { destacarProductoAction } from "@/lib/datos/acciones-portada";

/** Sesión falsa de Configuración: sin valor previo; `upsert` guarda y la bitácora no falla. */
function sesionConfig() {
  const upsert = vi.fn(async () => ({ error: null }));
  m.createClient.mockResolvedValue({
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
      upsert,
    })),
    auth: { getUser: async () => ({ data: { user: { id: "uid-jefa" } }, error: null }) },
  });
  m.crearClienteAdmin.mockReturnValue({ from: vi.fn(() => ({ insert: vi.fn(async () => ({ error: null })) })) });
  return upsert;
}

/** Sesión falsa de productos: la lectura devuelve `fila`; cada `update().eq()` se anota. */
function sesionProductos(fila: { estado: string; imagenes: string[] } | null) {
  const cambios: [unknown, string, unknown][] = [];
  m.createClient.mockResolvedValue({
    from: vi.fn(() => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: fila, error: null }) }) }),
      update: (valores: unknown) => ({
        eq: async (columna: string, valor: unknown) => {
          cambios.push([valores, columna, valor]);
          return { error: null };
        },
      }),
    })),
  });
  return cambios;
}

const FOTO = ["https://ejemplo.test/1.png"];

beforeEach(() => {
  vi.clearAllMocks();
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
});

describe("guardarConfigAction · portada", () => {
  it("guarda la marquesina normalizada e invalida la caché de la portada", async () => {
    const upsert = sesionConfig();
    expect(
      await guardarConfigAction("portada", { marquesina: [{ texto: "  Envío gratis ", inicio_en: "", fin_en: null }] }),
    ).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith(
      { clave: "portada", valor: { marquesina: [{ texto: "Envío gratis", inicio_en: null, fin_en: null }] } },
      { onConflict: "clave" },
    );
    expect(m.revalidateTag).toHaveBeenCalledWith("portada", "max");
  });

  it("no guarda más de 4 avisos", async () => {
    const upsert = sesionConfig();
    const cinco = Array.from({ length: 5 }, () => ({ texto: "Hola", inicio_en: null, fin_en: null }));
    expect(await guardarConfigAction("portada", { marquesina: cinco })).toEqual({
      ok: false,
      error: "La marquesina lleva hasta 4 avisos.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });
});

describe("destacarProductoAction", () => {
  it("solo la administradora", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Aux", rol: "auxiliar", activo: true });
    const cambios = sesionProductos({ estado: "activo", imagenes: FOTO });
    expect(await destacarProductoAction("p1")).toEqual({ ok: false, error: "No tienes permiso para esta acción." });
    expect(cambios).toEqual([]);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
  });

  it("no destaca un producto sin foto, que no está activo o que no existe", async () => {
    for (const fila of [{ estado: "activo", imagenes: [] }, { estado: "borrador", imagenes: FOTO }, null]) {
      const cambios = sesionProductos(fila);
      expect(await destacarProductoAction("p1")).toEqual({
        ok: false,
        error: "Solo se puede destacar un producto activo con foto.",
      });
      expect(cambios).toEqual([]);
    }
  });

  it("quita el destacado anterior, pone el nuevo e invalida productos, catálogo y portada", async () => {
    const cambios = sesionProductos({ estado: "activo", imagenes: FOTO });
    expect(await destacarProductoAction("p1")).toEqual({ ok: true });
    expect(cambios).toEqual([
      [{ destacado_portada: false }, "destacado_portada", true],
      [{ destacado_portada: true }, "id", "p1"],
    ]);
    for (const etiqueta of ["productos", "catalogo", "portada"]) {
      expect(m.revalidateTag).toHaveBeenCalledWith(etiqueta, "max");
    }
  });

  it("con null solo lo quita: la portada usa el más nuevo con foto", async () => {
    const cambios = sesionProductos(null);
    expect(await destacarProductoAction(null)).toEqual({ ok: true });
    expect(cambios).toEqual([[{ destacado_portada: false }, "destacado_portada", true]]);
  });
});

describe("guardarConfigAction · mostrar_agotados", () => {
  it("guarda sí o no e invalida la configuración y las listas del catálogo", async () => {
    const upsert = sesionConfig();
    expect(await guardarConfigAction("mostrar_agotados", false)).toEqual({ ok: true });
    expect(upsert).toHaveBeenCalledWith({ clave: "mostrar_agotados", valor: false }, { onConflict: "clave" });
    for (const etiqueta of ["config", "productos", "catalogo"]) {
      expect(m.revalidateTag).toHaveBeenCalledWith(etiqueta, "max");
    }
  });

  it("no acepta otra cosa que sí o no", async () => {
    const upsert = sesionConfig();
    expect(await guardarConfigAction("mostrar_agotados", "no")).toEqual({
      ok: false,
      error: "«Mostrar agotados» debe ser sí o no.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });
});

/**
 * obtenerPortada (Sección 6 §2.7), sin base: un buscarCatalogo falso que
 * reconoce la sección por sus filtros y puede fallar a pedido.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FacetaSerie } from "@/lib/catalogo/resultado";

vi.mock("server-only", () => ({}));

const estado = vi.hoisted(() => ({
  respuestas: {} as Record<string, unknown>,
  fallar: new Set<string>(),
  capturar: vi.fn(),
  /** Qué sección pidió la portada, según sus filtros. */
  seccionDe(
    f: { tipo: string },
    e: { destacado?: boolean; facetas?: boolean; stockMax?: number; cierreDias?: number },
  ): string {
    if (e.destacado) return "destacado";
    if (e.facetas) return "colecciones";
    if (e.stockMax) return "ultimas";
    if (f.tipo === "preventa") return e.cierreDias ? "porCerrar" : "preventas";
    return "nuevos";
  },
}));

vi.mock("@/lib/observabilidad", () => ({
  capturarError: (...a: unknown[]) => estado.capturar(...a),
}));
vi.mock("@/lib/datos/catalogo", () => ({
  buscarCatalogo: async (f: { tipo: string }, e: Parameters<typeof estado.seccionDe>[1]) => {
    const s = estado.seccionDe(f, e);
    if (estado.fallar.has(s)) throw new Error(`buscar_catalogo: 57014 ${s}`);
    return estado.respuestas[s] ?? { items: [], productos: [], facetas: null };
  },
}));

import { elegirColecciones, obtenerPortada } from "@/lib/datos/portada";

/** Una lectura: renglones de la RPC y sus tarjetas, en el mismo orden. */
function lectura(xs: { id: string; imagen?: string | null; comprable?: boolean; serie?: string }[]) {
  return {
    items: xs.map((x) => ({
      id: x.id,
      imagen: x.imagen ?? null,
      comprable: x.comprable ?? true,
      franquicia: x.serie ? { nombre: x.serie, slug: "serie" } : null,
    })),
    productos: xs.map((x) => ({ id: x.id, nombre: `Producto ${x.id}`, imagen: x.imagen ?? null })),
    facetas: null,
  };
}

const serie = (slug: string, n: number, extra: Partial<FacetaSerie> = {}): FacetaSerie => ({
  slug,
  nombre: slug.toUpperCase(),
  n,
  imagen: null,
  enPortada: false,
  orden: 0,
  ...extra,
});

describe("obtenerPortada", () => {
  beforeEach(() => {
    estado.respuestas = {};
    estado.fallar = new Set();
    estado.capturar.mockReset();
  });

  it("héroe: el destacado con foto, con su serie como etiqueta", async () => {
    estado.respuestas.destacado = lectura([{ id: "d", imagen: "/f.jpg", serie: "Sanrio" }]);
    estado.respuestas.nuevos = lectura([{ id: "n1", imagen: "/n.jpg" }]);
    expect((await obtenerPortada()).heroe).toMatchObject({ producto: { id: "d" }, serie: "Sanrio" });
  });

  it("héroe: sin foto en el destacado, el comprable más nuevo con foto; «Lo más nuevo» son 4", async () => {
    estado.respuestas.destacado = lectura([{ id: "d", imagen: null }]);
    estado.respuestas.nuevos = lectura([
      { id: "n1", imagen: null },
      { id: "n2", imagen: "/a.jpg", comprable: false },
      { id: "n3", imagen: "/b.jpg", serie: "Pokémon" },
      { id: "n4" },
      { id: "n5" },
    ]);
    const p = await obtenerPortada();
    expect(p.heroe).toMatchObject({ producto: { id: "n3" }, serie: "Pokémon" });
    expect(p.nuevos.map((x) => x.id)).toEqual(["n1", "n2", "n3", "n4"]);
  });

  it("sin destacado ni fotos no hay héroe (queda el marco de siempre)", async () => {
    estado.respuestas.nuevos = lectura([{ id: "n1" }]);
    expect((await obtenerPortada()).heroe).toBeNull();
  });

  it("una sección que falla se oculta y se registra; las demás siguen", async () => {
    estado.fallar.add("ultimas");
    estado.respuestas.preventas = lectura([{ id: "pv" }]);
    const p = await obtenerPortada();
    expect(p.ultimas).toEqual([]);
    expect(p.preventas.map((x) => x.id)).toEqual(["pv"]);
    expect(estado.capturar).toHaveBeenCalledWith("portada.seccion_fallida", expect.any(Error), {
      seccion: "ultimas",
    });
  });
});

describe("elegirColecciones", () => {
  it("con menos de 2 series con piezas, ninguna (se muestra «Por categoría»)", () => {
    expect(elegirColecciones([serie("a", 3)])).toEqual([]);
  });

  it("las marcadas «en portada», por su orden", () => {
    const r = elegirColecciones([
      serie("a", 9),
      serie("b", 1, { enPortada: true, orden: 2 }),
      serie("c", 1, { enPortada: true, orden: 1 }),
    ]);
    expect(r.map((s) => s.slug)).toEqual(["c", "b"]);
  });

  it("sin marcadas, las 6 con más piezas", () => {
    const r = elegirColecciones(Array.from({ length: 8 }, (_, i) => serie(`s${i}`, i + 1)));
    expect(r.map((s) => s.slug)).toEqual(["s7", "s6", "s5", "s4", "s3", "s2"]);
  });

  it("solo deja imágenes del Storage de Supabase (CSP y next/image)", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ejemplo.supabase.co");
    const ok = "https://ejemplo.supabase.co/storage/v1/object/public/productos/a.jpg";
    const r = elegirColecciones([
      serie("a", 2, { imagen: ok }),
      serie("b", 1, { imagen: "https://otro.example/b.jpg" }),
    ]);
    expect(r.map((s) => s.imagen)).toEqual([ok, null]);
    vi.unstubAllEnvs();
  });
});

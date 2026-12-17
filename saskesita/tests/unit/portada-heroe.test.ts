/**
 * B2 T15 (inv:catalogo, riesgo 8; decisión M6) · El héroe de la portada solo
 * muestra algo que se puede comprar: el destacado entra si es comprable y
 * tiene foto; si no, el primer comprable con foto de «Lo más nuevo».
 */
import { describe, expect, it, vi } from "vitest";
import type { ResultadoTienda } from "@/lib/datos/catalogo";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
vi.mock("@/lib/datos/catalogo", () => ({ buscarCatalogo: vi.fn() }));

import { elegirHeroe } from "@/lib/datos/portada";

type Renglon = { id: string; imagen?: string | null; comprable?: boolean; serie?: string };

/** Una lectura de buscar_catalogo: renglones y sus tarjetas, en el mismo orden. */
function lectura(xs: Renglon[]): ResultadoTienda {
  return {
    items: xs.map((x) => ({
      id: x.id,
      imagen: x.imagen ?? null,
      comprable: x.comprable ?? true,
      franquicia: x.serie ? { nombre: x.serie, slug: "serie" } : null,
    })),
    productos: xs.map((x) => ({ id: x.id, nombre: `Producto ${x.id}`, imagen: x.imagen ?? null })),
    facetas: null,
  } as unknown as ResultadoTienda;
}

const NUEVOS = lectura([
  { id: "n1", imagen: null },
  { id: "n2", imagen: "/n2.jpg", comprable: false },
  { id: "n3", imagen: "/n3.jpg", serie: "Pokémon" },
]);

describe("elegirHeroe", () => {
  it("el destacado comprable con foto es el héroe, con su serie", () => {
    const d = lectura([{ id: "d", imagen: "/d.jpg", serie: "Sanrio" }]);
    expect(elegirHeroe(d, NUEVOS)).toMatchObject({ producto: { id: "d" }, serie: "Sanrio" });
  });

  it("destacado agotado con foto: el primer comprable con foto de «Lo más nuevo»", () => {
    const d = lectura([{ id: "d", imagen: "/d.jpg", comprable: false }]);
    expect(elegirHeroe(d, NUEVOS)).toMatchObject({ producto: { id: "n3" }, serie: "Pokémon" });
  });

  it("destacado sin foto: igual", () => {
    const d = lectura([{ id: "d", imagen: null }]);
    expect(elegirHeroe(d, NUEVOS)).toMatchObject({ producto: { id: "n3" } });
  });

  it("preventa cerrada o con cupo lleno (no comprable): igual", () => {
    const d = lectura([{ id: "pv", imagen: "/pv.jpg", comprable: false, serie: "Chiikawa" }]);
    expect(elegirHeroe(d, NUEVOS)).toMatchObject({ producto: { id: "n3" }, serie: "Pokémon" });
  });

  it("sin destacado y sin nuevos comprables con foto: null", () => {
    expect(elegirHeroe(undefined, undefined)).toBeNull();
    expect(elegirHeroe(lectura([]), lectura([{ id: "n", imagen: "/n.jpg", comprable: false }]))).toBeNull();
  });
});

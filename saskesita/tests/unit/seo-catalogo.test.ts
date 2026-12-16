import { describe, expect, it } from "vitest";
import { parsearFiltros } from "@/lib/catalogo/filtros";
import { politicaSeo } from "@/lib/catalogo/seo-catalogo";

/** Matriz de indexación del catálogo (Sección 6 §2.5). */
const LISTAS = { categorias: ["figuras", "peluches"], series: ["pokemon"] };
const politica = (sp: Record<string, string | undefined>) => politicaSeo(parsearFiltros(sp), LISTAS);

describe("politicaSeo", () => {
  it.each([
    [{}, "/catalogo"],
    [{ categoria: "figuras" }, "/catalogo?categoria=figuras"],
    [{ franquicia: "pokemon" }, "/catalogo?franquicia=pokemon"],
    [{ preventa: "1" }, "/catalogo?preventa=1"],
    [{ categoria: "figuras", pagina: "2" }, "/catalogo?categoria=figuras&pagina=2"],
    [{ pagina: "3" }, "/catalogo?pagina=3"],
    [{ orden: "nuevos" }, "/catalogo"],
  ])("indexable con canonical propio: %j", (sp, canonical) => {
    expect(politica(sp)).toEqual({ indexar: true, canonical });
  });

  it.each([
    { q: "rem" },
    { disponibles: "1" },
    { fabricante: "bandai" },
    { orden: "precio_asc" },
    { categoria: "figuras", franquicia: "pokemon" },
    { preventa: "1", categoria: "figuras" },
    { categoria: "no-existe" },
    { franquicia: "oculta" },
  ])("noindex y sin canonical: %j", (sp) => {
    expect(politica(sp)).toEqual({ indexar: false, canonical: null });
  });

  it("si no se pudieron leer las listas, el slug cuenta como válido: un error nunca da noindex", () => {
    const sinListas = { categorias: null, series: null };
    expect(politicaSeo(parsearFiltros({ categoria: "figuras" }), sinListas)).toEqual({
      indexar: true,
      canonical: "/catalogo?categoria=figuras",
    });
    expect(politicaSeo(parsearFiltros({ franquicia: "lo-que-sea" }), sinListas).indexar).toBe(true);
  });
});

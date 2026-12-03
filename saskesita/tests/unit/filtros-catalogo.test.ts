import { describe, expect, it } from "vitest";
import {
  aRpc,
  chipsActivos,
  contarFiltros,
  FILTROS_VACIOS,
  limpiarQ,
  ordenesDisponibles,
  paginasVisibles,
  parsearFiltros,
  serializarFiltros,
} from "@/lib/catalogo/filtros";

/** Contrato de URL de /catalogo (Sección 6 §2.1). */
const desdeUrl = (url: string) =>
  parsearFiltros(Object.fromEntries(new URL(url, "http://local").searchParams));

describe("parsearFiltros y serializarFiltros", () => {
  it("ida y vuelta con el orden de claves canónico", () => {
    const url =
      "/catalogo?q=pikachu&preventa=1&categoria=peluches&franquicia=pokemon&fabricante=bandai&orden=precio_asc&pagina=3";
    expect(serializarFiltros(desdeUrl(url))).toBe(url);
    expect(serializarFiltros(parsearFiltros({ pagina: "2", categoria: "figuras", q: "rem" }))).toBe(
      "/catalogo?q=rem&categoria=figuras&pagina=2",
    );
  });

  it("si llegan preventa=1 y disponibles=1, gana Preventas", () => {
    expect(parsearFiltros({ preventa: "1", disponibles: "1" }).tipo).toBe("preventa");
    expect(parsearFiltros({ disponibles: "1" }).tipo).toBe("existencia");
    expect(parsearFiltros({}).tipo).toBe("todo");
  });

  it("orden, página, slugs y arreglos inválidos toman el valor por omisión", () => {
    const f = parsearFiltros({
      orden: "hackeo",
      pagina: "0",
      categoria: "Figuras!",
      franquicia: ["kny", "otra"],
      fabricante: "a".repeat(81),
    });
    expect(f).toMatchObject({ orden: null, pagina: 1, categoria: null, franquicia: "kny", fabricante: null });
    expect(parsearFiltros({ pagina: "9999" }).pagina).toBe(1);
    expect(parsearFiltros({ pagina: "700" }).pagina).toBe(500);
    expect(parsearFiltros({ pagina: "2.5" }).pagina).toBe(1);
  });

  it("q: caracteres de control, espacios, emoji sin partir, 200 caracteres y comillas", () => {
    expect(limpiarQ("pika\u0000chu")).toEqual({ q: "pikachu", exacto: false });
    expect(limpiarQ("  hola\t\n  mundo ")).toEqual({ q: "hola mundo", exacto: false });
    expect(limpiarQ("😀".repeat(100)).q).toBe("😀".repeat(80));
    expect(limpiarQ("a".repeat(200)).q).toHaveLength(80);
    expect(limpiarQ('"peluche kuromi"')).toEqual({ q: "peluche kuromi", exacto: true });
    expect(limpiarQ("“nezuko”")).toEqual({ q: "nezuko", exacto: true });
    expect(limpiarQ('""')).toEqual({ q: "", exacto: false });
    expect(limpiarQ(["primera", "segunda"])).toEqual({ q: "primera", exacto: false });
    expect(serializarFiltros({ ...FILTROS_VACIOS, q: "peluche kuromi", exacto: true })).toBe(
      "/catalogo?q=%22peluche+kuromi%22",
    );
  });

  it("cambiar un filtro quita la página; la pestaña conserva q y dimensiones y quita un orden que ya no aplica", () => {
    const f = parsearFiltros({ q: "rem", preventa: "1", categoria: "figuras", orden: "llegada", pagina: "4" });
    expect(serializarFiltros(f, { categoria: "peluches" })).toBe(
      "/catalogo?q=rem&preventa=1&categoria=peluches&orden=llegada",
    );
    expect(serializarFiltros(f, { tipo: "todo" })).toBe("/catalogo?q=rem&categoria=figuras");
    expect(serializarFiltros(f, { pagina: 5 })).toBe(
      "/catalogo?q=rem&preventa=1&categoria=figuras&orden=llegada&pagina=5",
    );
  });

  it("órdenes disponibles y órdenes por omisión (que no viajan en la URL)", () => {
    expect(ordenesDisponibles("todo", false).map((o) => o.clave)).toEqual(["nuevos", "precio_asc", "precio_desc"]);
    expect(ordenesDisponibles("preventa", true).map((o) => o.clave)).toEqual([
      "relevancia",
      "nuevos",
      "precio_asc",
      "precio_desc",
      "llegada",
      "cierre",
    ]);
    expect(ordenesDisponibles("todo", false)[1].etiqueta).toBe("Precio: menor a mayor");
    expect(parsearFiltros({ orden: "nuevos" }).orden).toBeNull();
    expect(parsearFiltros({ preventa: "1", orden: "llegada" }).orden).toBeNull();
    expect(parsearFiltros({ orden: "relevancia" }).orden).toBeNull();
    expect(parsearFiltros({ orden: "llegada" }).orden).toBeNull();
    // M3: «Cierra pronto» solo en Preventas.
    expect(parsearFiltros({ preventa: "1", orden: "cierre" }).orden).toBe("cierre");
    expect(parsearFiltros({ orden: "cierre" }).orden).toBeNull();
    expect(serializarFiltros(FILTROS_VACIOS)).toBe("/catalogo");
  });

  it("chips: la búsqueda y cada dimensión con su enlace para quitarla", () => {
    const f = parsearFiltros({ q: "rem", disponibles: "1", categoria: "figuras", fabricante: "bandai" });
    expect(chipsActivos(f, { categoria: "Figuras" })).toEqual([
      { clave: "q", etiqueta: "«rem»", href: "/catalogo?disponibles=1&categoria=figuras&fabricante=bandai" },
      { clave: "categoria", etiqueta: "Figuras", href: "/catalogo?q=rem&disponibles=1&fabricante=bandai" },
      { clave: "fabricante", etiqueta: "bandai", href: "/catalogo?q=rem&disponibles=1&categoria=figuras" },
    ]);
    expect(contarFiltros(f)).toBe(2);
  });

  it("aRpc: claves en orden fijo y sin valores por omisión (es la clave de caché)", () => {
    const p = aRpc(
      parsearFiltros({ q: '"rem"', preventa: "1", categoria: "figuras", pagina: "2" }),
      { facetas: true },
      false,
    );
    expect(Object.keys(p)).toEqual([
      "q",
      "exacto",
      "tipo",
      "categoria",
      "pagina",
      "por_pagina",
      "facetas",
      "incluir_agotados",
    ]);
    expect(p).toEqual({
      q: "rem",
      exacto: true,
      tipo: "preventa",
      categoria: "figuras",
      pagina: 2,
      por_pagina: 24,
      facetas: true,
      incluir_agotados: false,
    });
    expect(aRpc(FILTROS_VACIOS, { porPagina: 4, orden: "ultimas", stockMax: 3 })).toEqual({
      orden: "ultimas",
      stock_max: 3,
      por_pagina: 4,
    });
  });

  it("paginasVisibles: todas hasta 7; después primera, vecinas y última con «…»", () => {
    expect(paginasVisibles(1, 5)).toEqual([1, 2, 3, 4, 5]);
    expect(paginasVisibles(6, 20)).toEqual([1, null, 5, 6, 7, null, 20]);
    expect(paginasVisibles(1, 20)).toEqual([1, 2, null, 20]);
    expect(paginasVisibles(20, 20)).toEqual([1, null, 19, 20]);
  });
});

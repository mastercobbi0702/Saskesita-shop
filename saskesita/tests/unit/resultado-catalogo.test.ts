import { describe, expect, it } from "vitest";
import { leerResultadoCatalogo } from "@/lib/catalogo/resultado";

/** Lector tolerante del jsonb de buscar_catalogo (Sección 6 §1.7). */
const CRUDO = {
  total: 2,
  pagina: 1,
  por_pagina: 24,
  orden: "relevancia",
  modo: "parecida",
  contexto: {
    categoria: { slug: "figuras", nombre: "Figuras", icono: "🎎" },
    franquicia: null,
    fabricante: { slug: "gsc", nombre: "Good Smile" },
  },
  items: [
    {
      id: "p1",
      slug: "figura-nezuko",
      nombre: "Figura Nezuko",
      imagen: "https://cdn.ejemplo/nezuko.jpg",
      imagen2: "https://cdn.ejemplo/nezuko-2.jpg",
      precio_desde: "900.00",
      es_preventa: true,
      anticipo_pct: null,
      anticipo_desde: 250,
      stock: 0,
      comprable: true,
      motivo_no_comprable: null,
      llegada: "2027-03-15",
      categoria: { nombre: "Figuras", slug: "figuras", icono: null },
      fabricante: { nombre: "Bandai", slug: null },
      franquicia: { nombre: "Kimetsu no Yaiba", slug: "kny" },
    },
    {
      id: "p2",
      slug: "llavero",
      nombre: "Llavero",
      imagen: null,
      precio_desde: 100,
      es_preventa: false,
      stock: -3,
      comprable: false,
      motivo_no_comprable: "motivo_desconocido",
      llegada: null,
      categoria: null,
      fabricante: null,
      franquicia: null,
    },
    { id: "", slug: "roto", nombre: "Sin id" },
    "basura",
  ],
  facetas: {
    categorias: [
      { slug: "figuras", nombre: "Figuras", n: 3 },
      { slug: "vacia", nombre: "Vacía", n: 0 },
    ],
    franquicias: [{ slug: "kny", nombre: "Kimetsu no Yaiba", n: 2, imagen: null, en_portada: true, orden: 1 }],
    fabricantes: "no-es-lista",
  },
  sugerencias: [
    { tipo: "franquicia", slug: "sanrio", nombre: "Sanrio", n: 4 },
    { tipo: "otro", slug: "x", nombre: "X", n: 1 },
  ],
};

describe("leerResultadoCatalogo", () => {
  it("lee la forma completa y descarta lo mal formado", () => {
    const r = leerResultadoCatalogo(CRUDO);
    expect(r).toMatchObject({
      total: 2,
      pagina: 1,
      porPagina: 24,
      orden: "relevancia",
      modo: "parecida",
      contexto: {
        categoria: { slug: "figuras", nombre: "Figuras", icono: "🎎" },
        franquicia: null,
        fabricante: { slug: "gsc", nombre: "Good Smile" },
      },
    });
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toEqual({
      id: "p1",
      slug: "figura-nezuko",
      nombre: "Figura Nezuko",
      imagen: "https://cdn.ejemplo/nezuko.jpg",
      imagen2: "https://cdn.ejemplo/nezuko-2.jpg",
      precioDesde: 900,
      esPreventa: true,
      anticipoPct: null,
      anticipoDesde: 250,
      stock: 0,
      comprable: true,
      motivoNoComprable: null,
      llegada: "2027-03-15",
      categoria: { nombre: "Figuras", slug: "figuras", icono: null },
      fabricante: { nombre: "Bandai", slug: null },
      franquicia: { nombre: "Kimetsu no Yaiba", slug: "kny" },
      cierreEn: null,
      lugaresRestantes: null,
    });
    // Stock negativo → 0; no comprable con motivo desconocido → «agotado».
    // Sin imagen2 (un producto con una sola foto): null, sin romper nada.
    expect(r.items[1]).toMatchObject({ stock: 0, comprable: false, motivoNoComprable: "agotado", imagen2: null });
    expect(r.facetas).toEqual({
      categorias: [{ slug: "figuras", nombre: "Figuras", n: 3 }],
      franquicias: [{ slug: "kny", nombre: "Kimetsu no Yaiba", n: 2, imagen: null, enPortada: true, orden: 1 }],
      fabricantes: [],
    });
    expect(r.sugerencias).toEqual([{ tipo: "franquicia", slug: "sanrio", nombre: "Sanrio", n: 4 }]);
  });

  it.each([null, undefined, "x", 5, [], { items: "no" }])(
    "con %j devuelve un resultado vacío válido",
    (crudo) => {
      const r = leerResultadoCatalogo(crudo);
      expect(r).toMatchObject({ total: 0, items: [], facetas: null, sugerencias: [], modo: null });
    },
  );

  it("lee los campos de M3 cuando vienen", () => {
    const r = leerResultadoCatalogo({
      items: [
        {
          id: "p",
          slug: "s",
          nombre: "N",
          comprable: false,
          motivo_no_comprable: "cupo_lleno",
          cierre_en: "2026-12-01T05:59:00+00:00",
          lugares_restantes: 0,
        },
      ],
    });
    expect(r.items[0]).toMatchObject({
      motivoNoComprable: "cupo_lleno",
      cierreEn: "2026-12-01T05:59:00+00:00",
      lugaresRestantes: 0,
    });
  });

  it("lee imagen e imagen2; con una sola foto o ninguna, imagen2 es null", () => {
    const r = leerResultadoCatalogo({
      items: [
        { id: "a", slug: "a", nombre: "A", imagen: "https://f.test/1.jpg", imagen2: "https://f.test/2.jpg" },
        { id: "b", slug: "b", nombre: "B", imagen: "https://f.test/1.jpg", imagen2: null },
        { id: "c", slug: "c", nombre: "C" },
      ],
    });
    expect(r.items.map((i) => [i.imagen, i.imagen2])).toEqual([
      ["https://f.test/1.jpg", "https://f.test/2.jpg"],
      ["https://f.test/1.jpg", null],
      [null, null],
    ]);
  });
});

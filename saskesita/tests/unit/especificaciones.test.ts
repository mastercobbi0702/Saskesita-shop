import { describe, expect, it } from "vitest";
import {
  especificacionesFicha,
  type DatosEspecificaciones,
} from "@/lib/catalogo/especificaciones";

/** Ficha vacía; cada caso pisa lo que necesita. */
const VACIA: DatosEspecificaciones = {
  fabricante: null,
  marca: null,
  franquicia: null,
  escala: null,
  alturaCm: null,
  material: null,
  paisOrigen: null,
  atributos: [],
};

describe("especificacionesFicha (Sección 6 §2.8)", () => {
  it("ordena las tipadas y deja solo los atributos libres que no las repiten", () => {
    const filas = especificacionesFicha({
      ...VACIA,
      fabricante: { nombre: "Good Smile Company" },
      marca: "Good Smile",
      franquicia: { nombre: "Kimetsu no Yaiba" },
      escala: "1/7",
      alturaCm: 25.5,
      material: "PVC",
      paisOrigen: "Japón",
      atributos: [
        { etiqueta: "Escala", valor: "1/8" },
        { etiqueta: "Tamaño", valor: "25 cm" },
        { etiqueta: " MATERIALES ", valor: "PVC y ABS" },
        { etiqueta: "Incluye", valor: "Base transparente" },
      ],
    });
    expect(filas).toEqual([
      { etiqueta: "Fabricante", valor: "Good Smile Company" },
      { etiqueta: "Serie", valor: "Kimetsu no Yaiba" },
      { etiqueta: "Escala", valor: "1/7" },
      { etiqueta: "Altura", valor: "25.5 cm" },
      { etiqueta: "Material", valor: "PVC" },
      { etiqueta: "País de origen", valor: "Japón" },
      { etiqueta: "Incluye", valor: "Base transparente" },
    ]);
  });

  it("sin fabricante usa la marca heredada, recortada", () => {
    expect(especificacionesFicha({ ...VACIA, marca: "  Bandai " })).toEqual([
      { etiqueta: "Fabricante", valor: "Bandai" },
    ]);
  });

  it("una altura entera sale sin decimales", () => {
    expect(especificacionesFicha({ ...VACIA, alturaCm: 15 })).toEqual([
      { etiqueta: "Altura", valor: "15 cm" },
    ]);
  });

  it("si la tipada no tiene valor, el atributo libre equivalente se conserva", () => {
    const atributos = [
      { etiqueta: "Escala", valor: "1/6" },
      { etiqueta: "Altura", valor: "30 cm" },
      { etiqueta: "Material", valor: "Felpa" },
    ];
    expect(especificacionesFicha({ ...VACIA, atributos })).toEqual(atributos);
  });

  it("sin datos no hay filas", () => {
    expect(especificacionesFicha({ ...VACIA, marca: "   " })).toEqual([]);
  });

  it("Fabricante y Serie con slug enlazan a su filtro del catálogo (fase 7b)", () => {
    const filas = especificacionesFicha({
      ...VACIA,
      fabricante: { nombre: "Good Smile Company", slug: "good-smile-company" },
      franquicia: { nombre: "Kimetsu no Yaiba", slug: "kimetsu-no-yaiba" },
    });
    expect(filas).toEqual([
      { etiqueta: "Fabricante", valor: "Good Smile Company", href: "/catalogo?fabricante=good-smile-company" },
      { etiqueta: "Serie", valor: "Kimetsu no Yaiba", href: "/catalogo?franquicia=kimetsu-no-yaiba" },
    ]);
  });

  it("la marca heredada no enlaza: no tiene slug", () => {
    expect(especificacionesFicha({ ...VACIA, marca: "Bandai" })[0]).not.toHaveProperty("href");
  });
});

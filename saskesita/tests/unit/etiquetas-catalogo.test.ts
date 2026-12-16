import { describe, expect, it } from "vitest";
import {
  generarSlug,
  parsearAlias,
  prepararEtiqueta,
  type EtiquetaInput,
} from "@/lib/datos/etiquetas-catalogo";

const BASE: EtiquetaInput = {
  nombre: "Kimetsu no Yaiba",
  slug: "",
  alias: "",
  activo: true,
  enPortada: false,
  orden: 0,
  imagen: "",
};

describe("generarSlug", () => {
  it("quita acentos y signos y une con guiones", () => {
    expect(generarSlug("Kimetsu no Yaiba!")).toBe("kimetsu-no-yaiba");
    expect(generarSlug("  Pokémon  ")).toBe("pokemon");
  });
  it("un nombre no latino no da slug", () => {
    expect(generarSlug("バンダイ")).toBe("");
  });
  it("corta a 80 caracteres sin dejar un guion al final", () => {
    const slug = generarSlug(`${"a".repeat(79)} b`);
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith("-")).toBe(false);
  });
});

describe("parsearAlias", () => {
  it("separa por coma, recorta y quita vacíos y repetidos sin distinguir mayúsculas", () => {
    expect(parsearAlias("Demon Slayer, KNY, , demon slayer ,GSC")).toEqual([
      "Demon Slayer",
      "KNY",
      "GSC",
    ]);
  });
  it("vacío da arreglo vacío", () => {
    expect(parsearAlias("   ")).toEqual([]);
  });
});

describe("prepararEtiqueta", () => {
  it("fabricantes: solo nombre, slug (del nombre si va vacío) y alias", () => {
    expect(
      prepararEtiqueta("fabricantes", {
        ...BASE,
        nombre: " Good Smile Company ",
        alias: "GSC",
        orden: 5,
      }),
    ).toEqual({
      ok: true,
      valor: { nombre: "Good Smile Company", slug: "good-smile-company", alias: ["GSC"] },
    });
  });

  it("series: suma activo, en_portada, orden entero e imagen (vacía → null)", () => {
    expect(
      prepararEtiqueta("franquicias", {
        ...BASE,
        slug: "KNY",
        alias: "Demon Slayer",
        enPortada: true,
        orden: 2.7,
      }),
    ).toEqual({
      ok: true,
      valor: {
        nombre: "Kimetsu no Yaiba",
        slug: "kny",
        alias: ["Demon Slayer"],
        activo: true,
        en_portada: true,
        orden: 2,
        imagen: null,
      },
    });
  });

  it("rechaza el nombre vacío", () => {
    expect(prepararEtiqueta("fabricantes", { ...BASE, nombre: "  " })).toEqual({
      ok: false,
      error: "El nombre es obligatorio.",
    });
  });

  it("con un nombre no latino pide escribir el slug", () => {
    expect(prepararEtiqueta("fabricantes", { ...BASE, nombre: "バンダイ" })).toEqual({
      ok: false,
      error: "Escribe un slug con letras sin acentos, números y guiones (ej. bandai).",
    });
  });

  it("rechaza más de 10 otros nombres", () => {
    const alias = Array.from({ length: 11 }, (_, i) => `n${i}`).join(", ");
    expect(prepararEtiqueta("fabricantes", { ...BASE, alias })).toEqual({
      ok: false,
      error: "Máximo 10 otros nombres.",
    });
  });

  it("la imagen de una serie debe empezar con https://", () => {
    expect(
      prepararEtiqueta("franquicias", { ...BASE, imagen: "http://x.com/a.jpg" }),
    ).toEqual({
      ok: false,
      error: "La imagen debe ser una dirección que empiece con https://.",
    });
    const ok = prepararEtiqueta("franquicias", {
      ...BASE,
      imagen: " https://x.com/a.jpg ",
    });
    expect(ok.ok && ok.valor.imagen).toBe("https://x.com/a.jpg");
  });
});

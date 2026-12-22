/**
 * B2 T7 · A/H1 · El carrito se pone al día solo (inv:compra/F1/10, F14/6, F1/4).
 *
 * `aplicarRefresco(articulos, frescos)` compara el carrito guardado en
 * localStorage con lo que hoy dice la BD (`leerVariantesFrescas`) y devuelve el
 * carrito al día y un aviso por cada cosa que la clienta tiene que saber.
 * Sin cambios devuelve el MISMO arreglo y cero avisos: el contexto no vuelve a
 * renderizar y no hay bucles.
 */
import { describe, expect, it } from "vitest";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { aplicarRefresco, type VarianteFresca } from "@/lib/carrito/refresco";
import { TOPE_CANTIDAD_PREVENTA } from "@/lib/constantes";

function articulo(p: Partial<ArticuloCarrito> = {}): ArticuloCarrito {
  return {
    varianteId: "v1",
    slug: "kiki",
    nombre: "Figura Kiki",
    categoria: "Figuras",
    varianteDesc: null,
    precio: 500,
    esPreventa: false,
    anticipoPct: null,
    anticipoMinimoMonto: null,
    fechaEstimada: null,
    cantidad: 1,
    stockMax: 5,
    ...p,
  };
}

function fresca(p: Partial<VarianteFresca> = {}): VarianteFresca {
  return {
    varianteId: "v1",
    disponible: true,
    precio: 500,
    stock: 5,
    esPreventa: false,
    anticipoPct: null,
    anticipoMinimoMonto: null,
    fechaEstimada: null,
    ...p,
  };
}

const PREVENTA = { esPreventa: true, anticipoPct: 30, fechaEstimada: "2027-03-15", stockMax: TOPE_CANTIDAD_PREVENTA };

describe("aplicarRefresco", () => {
  it("precio distinto: se actualiza y avisa con las dos cifras", () => {
    const r = aplicarRefresco([articulo({ precio: 400 })], [fresca({ precio: 500 })]);
    expect(r.articulos[0].precio).toBe(500);
    expect(r.avisos).toEqual(["El precio de Figura Kiki cambió de $400.00 a $500.00."]);
  });

  it("anticipo distinto: se actualiza y avisa", () => {
    const r = aplicarRefresco(
      [articulo({ ...PREVENTA, precio: 1000 })],
      [fresca({ ...PREVENTA, precio: 1000, anticipoPct: 40, stock: 0 })],
    );
    expect(r.articulos[0].anticipoPct).toBe(40);
    expect(r.avisos).toEqual(["El anticipo de Figura Kiki cambió."]);

    const monto = aplicarRefresco(
      [articulo({ ...PREVENTA, anticipoPct: null, anticipoMinimoMonto: 200 })],
      [fresca({ ...PREVENTA, anticipoPct: null, anticipoMinimoMonto: 250, stock: 0 })],
    );
    expect(monto.articulos[0].anticipoMinimoMonto).toBe(250);
    expect(monto.avisos).toEqual(["El anticipo de Figura Kiki cambió."]);
  });

  it("fecha distinta: se actualiza y avisa con el mes y el año", () => {
    const r = aplicarRefresco(
      [articulo({ ...PREVENTA })],
      [fresca({ ...PREVENTA, fechaEstimada: "2027-05-20", stock: 0 })],
    );
    expect(r.articulos[0].fechaEstimada).toBe("2027-05-20");
    expect(r.avisos).toEqual(["La fecha estimada de Figura Kiki cambió a mayo de 2027."]);
  });

  it("variante ausente o no disponible: se quita y avisa", () => {
    const ausente = aplicarRefresco([articulo()], []);
    expect(ausente.articulos).toEqual([]);
    expect(ausente.avisos).toEqual(["Figura Kiki ya no está disponible y la quitamos de tu carrito."]);

    const apagada = aplicarRefresco(
      [articulo(), articulo({ varianteId: "v2", nombre: "Peluche Jiji" })],
      [fresca({ disponible: false }), fresca({ varianteId: "v2" })],
    );
    expect(apagada.articulos.map((a) => a.varianteId)).toEqual(["v2"]);
    expect(apagada.avisos).toEqual(["Figura Kiki ya no está disponible y la quitamos de tu carrito."]);
  });

  it("de contado sin stock: se quita y avisa que se agotó", () => {
    const r = aplicarRefresco([articulo({ cantidad: 2 })], [fresca({ stock: 0 })]);
    expect(r.articulos).toEqual([]);
    expect(r.avisos).toEqual(["Figura Kiki se agotó y la quitamos de tu carrito."]);
  });

  it("stock menor a la cantidad: la cantidad baja al stock y avisa", () => {
    const r = aplicarRefresco([articulo({ cantidad: 4, stockMax: 10 })], [fresca({ stock: 2 })]);
    expect(r.articulos[0].cantidad).toBe(2);
    expect(r.articulos[0].stockMax).toBe(2);
    expect(r.avisos).toEqual(["Solo quedan 2 piezas de Figura Kiki; ajustamos tu carrito."]);

    const una = aplicarRefresco([articulo({ cantidad: 3 })], [fresca({ stock: 1 })]);
    expect(una.articulos[0].cantidad).toBe(1);
    expect(una.avisos).toEqual(["Solo queda 1 pieza de Figura Kiki; ajustamos tu carrito."]);
  });

  it("el tope de «+» usa el stock al día, sin aviso si la cantidad cabe (inv:compra/F1/4)", () => {
    const r = aplicarRefresco([articulo({ cantidad: 1, stockMax: 50 })], [fresca({ stock: 3 })]);
    expect(r.articulos[0].stockMax).toBe(3);
    expect(r.articulos[0].cantidad).toBe(1);
    expect(r.avisos).toEqual([]);
  });

  it("de contado a preventa: el tope del renglón pasa a TOPE_CANTIDAD_PREVENTA", () => {
    const r = aplicarRefresco(
      [articulo({ stockMax: 1 })],
      [fresca({ ...PREVENTA, precio: 500, stock: 0 })],
    );
    expect(r.articulos[0].esPreventa).toBe(true);
    expect(r.articulos[0].stockMax).toBe(TOPE_CANTIDAD_PREVENTA);
    expect(r.articulos[0].anticipoPct).toBe(30);
    expect(r.articulos[0].fechaEstimada).toBe("2027-03-15");
  });

  it("varios cambios a la vez: un aviso por cada uno, en el orden del carrito", () => {
    const r = aplicarRefresco(
      [articulo({ precio: 400 }), articulo({ varianteId: "v2", nombre: "Peluche Jiji", cantidad: 3 })],
      [fresca({ precio: 500 }), fresca({ varianteId: "v2", stock: 0 })],
    );
    expect(r.articulos.map((a) => a.varianteId)).toEqual(["v1"]);
    expect(r.avisos).toEqual([
      "El precio de Figura Kiki cambió de $400.00 a $500.00.",
      "Peluche Jiji se agotó y la quitamos de tu carrito.",
    ]);
  });

  it("dos variantes del mismo producto: cada aviso dice de cuál se trata", () => {
    const r = aplicarRefresco(
      [
        articulo({ varianteId: "v1", varianteDesc: "S", precio: 400 }),
        articulo({ varianteId: "v2", varianteDesc: "M", precio: 400, cantidad: 3 }),
      ],
      [fresca({ varianteId: "v1", precio: 500 }), fresca({ varianteId: "v2", precio: 500, stock: 1 })],
    );
    expect(r.avisos).toEqual([
      "El precio de Figura Kiki (S) cambió de $400.00 a $500.00.",
      "El precio de Figura Kiki (M) cambió de $400.00 a $500.00.",
      "Solo queda 1 pieza de Figura Kiki (M); ajustamos tu carrito.",
    ]);
    expect(new Set(r.avisos).size).toBe(r.avisos.length);
  });

  it("sin cambios: el mismo arreglo y cero avisos", () => {
    const articulos = [articulo(), articulo({ varianteId: "v2", ...PREVENTA })];
    const r = aplicarRefresco(articulos, [fresca(), fresca({ varianteId: "v2", ...PREVENTA, stock: 0 })]);
    expect(r.articulos).toBe(articulos);
    expect(r.avisos).toEqual([]);
    // Y otra vez con lo ya refrescado: estable.
    const otra = aplicarRefresco(r.articulos, [fresca(), fresca({ varianteId: "v2", ...PREVENTA, stock: 0 })]);
    expect(otra.articulos).toBe(articulos);
  });

  it("un centavo de diferencia por redondeo no es un cambio", () => {
    const articulos = [articulo({ precio: 499.999 })];
    const r = aplicarRefresco(articulos, [fresca({ precio: 500 })]);
    expect(r.avisos).toEqual([]);
  });
});

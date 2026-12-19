/**
 * B2 T7 · Tope de 20 piezas por pedido en el carrito (T&C 3.7; hueco Compra 8).
 *
 * `crear_pedido` rechaza más de 20 piezas (LIMITE_PIEZAS_EXCEDIDO). El carrito
 * no deja llegar ahí: `agregar` y `cambiarCantidad` se quedan en 20 en total y
 * avisan «Cada pedido puede llevar hasta 20 piezas.»; un carrito guardado con
 * más (pestaña vieja, localStorage editado) se recorta al cargarlo.
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { LIMITE_PIEZAS_PEDIDO } from "@/lib/constantes";
import {
  AVISO_TOPE_PIEZAS,
  acotarPedido,
  agregarAlCarrito,
  cambiarCantidadEnCarrito,
} from "@/lib/carrito/tope";

function articulo(p: Partial<ArticuloCarrito> & Pick<ArticuloCarrito, "varianteId">): ArticuloCarrito {
  return {
    slug: p.varianteId,
    nombre: `Figura ${p.varianteId}`,
    categoria: "Figuras",
    varianteDesc: null,
    precio: 100,
    esPreventa: false,
    anticipoPct: null,
    cantidad: 1,
    stockMax: 50,
    ...p,
  };
}

const sinCantidad = ({ cantidad: _c, ...resto }: ArticuloCarrito) => resto;
const piezas = (xs: ArticuloCarrito[]) => xs.reduce((s, a) => s + a.cantidad, 0);

describe("tope de piezas por pedido (T&C 3.7)", () => {
  it("es 20, igual que el LIMITE_PIEZAS de crear_pedido", () => {
    expect(LIMITE_PIEZAS_PEDIDO).toBe(20);
    expect(AVISO_TOPE_PIEZAS).toBe("Cada pedido puede llevar hasta 20 piezas.");
    // La última migración que define crear_pedido usa el mismo número.
    const dir = resolve(process.cwd(), "supabase/migrations");
    const ultima = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) => readFileSync(resolve(dir, f), "utf8").includes("function public.crear_pedido("))
      .at(-1)!;
    const sql = readFileSync(resolve(dir, ultima), "utf8");
    expect(sql).toContain(`v_piezas_total > ${LIMITE_PIEZAS_PEDIDO} then raise exception 'LIMITE_PIEZAS_EXCEDIDO'`);
  });

  it("19 + 2 de otra pieza deja 20 y avisa", () => {
    const antes = [articulo({ varianteId: "a", cantidad: 19 })];
    const r = agregarAlCarrito(antes, sinCantidad(articulo({ varianteId: "b" })), 2);
    expect(piezas(r.articulos)).toBe(20);
    expect(r.articulos.find((a) => a.varianteId === "b")?.cantidad).toBe(1);
    expect(r.agregadas).toBe(1);
    expect(r.topado).toBe(true);
  });

  it("19 + 2 de la misma pieza deja 20 y avisa", () => {
    const antes = [articulo({ varianteId: "a", cantidad: 19 })];
    const r = agregarAlCarrito(antes, sinCantidad(antes[0]), 2);
    expect(r.articulos).toHaveLength(1);
    expect(r.articulos[0].cantidad).toBe(20);
    expect(r.agregadas).toBe(1);
    expect(r.topado).toBe(true);
  });

  it("con 20, «+» no suma y avisa", () => {
    const antes = [articulo({ varianteId: "a", cantidad: 12 }), articulo({ varianteId: "b", cantidad: 8 })];
    const r = cambiarCantidadEnCarrito(antes, "b", 9);
    expect(r.articulos).toBe(antes);
    expect(piezas(r.articulos)).toBe(20);
    expect(r.topado).toBe(true);
  });

  it("con 20, agregar otra pieza no la agrega", () => {
    const antes = [articulo({ varianteId: "a", cantidad: 20 })];
    const r = agregarAlCarrito(antes, sinCantidad(articulo({ varianteId: "b" })), 1);
    expect(r.articulos.map((a) => a.varianteId)).toEqual(["a"]);
    expect(r.agregadas).toBe(0);
    expect(r.topado).toBe(true);
  });

  it("debajo del tope no avisa; bajar la cantidad tampoco", () => {
    const antes = [articulo({ varianteId: "a", cantidad: 5 })];
    const mas = agregarAlCarrito(antes, sinCantidad(antes[0]), 3);
    expect(mas.articulos[0].cantidad).toBe(8);
    expect(mas.agregadas).toBe(3);
    expect(mas.topado).toBe(false);
    const menos = cambiarCantidadEnCarrito([articulo({ varianteId: "a", cantidad: 20 })], "a", 19);
    expect(menos.articulos[0].cantidad).toBe(19);
    expect(menos.topado).toBe(false);
  });

  it("el tope del renglón sigue: contado hasta su stock, preventa hasta 99", () => {
    const contado = agregarAlCarrito([], sinCantidad(articulo({ varianteId: "c", stockMax: 3 })), 5);
    expect(contado.articulos[0].cantidad).toBe(3);
    expect(contado.agregadas).toBe(3);
    expect(contado.topado).toBe(false);
    const preventa = cambiarCantidadEnCarrito([articulo({ varianteId: "p", esPreventa: true, stockMax: 99 })], "p", 25);
    expect(preventa.articulos[0].cantidad).toBe(20);
    expect(preventa.topado).toBe(true);
  });

  it("un carrito guardado con más de 20 se recorta al cargarlo, desde el final", () => {
    const una = acotarPedido([articulo({ varianteId: "a", cantidad: 21 })]);
    expect(una.articulos[0].cantidad).toBe(20);
    expect(una.topado).toBe(true);

    const dos = acotarPedido([articulo({ varianteId: "a", cantidad: 15 }), articulo({ varianteId: "b", cantidad: 10 })]);
    expect(dos.articulos.map((a) => a.cantidad)).toEqual([15, 5]);

    const sobra = acotarPedido([articulo({ varianteId: "a", cantidad: 20 }), articulo({ varianteId: "b", cantidad: 3 })]);
    expect(sobra.articulos.map((a) => a.varianteId)).toEqual(["a"]);

    const bien = [articulo({ varianteId: "a", cantidad: 20 })];
    const igual = acotarPedido(bien);
    expect(igual.articulos).toBe(bien);
    expect(igual.topado).toBe(false);
  });
});

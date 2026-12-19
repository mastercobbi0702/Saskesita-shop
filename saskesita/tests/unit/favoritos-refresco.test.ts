/**
 * B2 T12 · CAT-08/6 · Favoritos con precio y estado al día.
 *
 * La lista de favoritos guarda en localStorage una «foto» de cada tarjeta.
 * `fusionarFavoritos(guardados, frescos)` la pone al día con lo que hoy dice la
 * BD (`tarjetasPorIds`): conserva el orden de la clienta, cambia cada tarjeta
 * por la de hoy y quita las que ya no están (desactivadas o borradas), y dice
 * cuántas quitó para avisarle.
 */
import { describe, expect, it } from "vitest";
import type { Producto } from "@/components/tienda/TarjetaProducto";
import { avisoFavoritosQuitados, fusionarFavoritos } from "@/lib/favoritos/refresco";

function tarjeta(id: string, p: Partial<Producto> = {}): Producto {
  return {
    id,
    categoria: "Figura",
    nombre: `Figura ${id}`,
    precio: "400.00",
    preventa: false,
    agotado: false,
    motivoNoComprable: null,
    stockTotal: 5,
    href: `/producto/${id}`,
    imagen: null,
    fechaEstimada: null,
    ...p,
  };
}

describe("fusionarFavoritos (B2 T12)", () => {
  it("conserva el orden de la lista guardada, no el de la BD", () => {
    const guardados = [tarjeta("c"), tarjeta("a"), tarjeta("b")];
    const frescos = [tarjeta("a"), tarjeta("b"), tarjeta("c")];
    const r = fusionarFavoritos(guardados, frescos);
    expect(r.favoritos.map((p) => p.id)).toEqual(["c", "a", "b"]);
    expect(r.quitados).toBe(0);
  });

  it("cambia precio, agotado, motivo, foto y fecha por los de hoy", () => {
    const guardados = [
      tarjeta("a", { precio: "400.00", imagen: "/vieja.png" }),
      tarjeta("b", { stockTotal: 5 }),
      tarjeta("c", { preventa: true, fechaEstimada: "2027-01-15" }),
    ];
    const frescos = [
      tarjeta("a", { precio: "500.00", imagen: "/nueva.png" }),
      tarjeta("b", { agotado: true, motivoNoComprable: "agotado", stockTotal: 0 }),
      tarjeta("c", { preventa: true, fechaEstimada: "2027-03-15" }),
    ];
    const r = fusionarFavoritos(guardados, frescos);
    expect(r.favoritos[0]).toMatchObject({ precio: "500.00", imagen: "/nueva.png" });
    expect(r.favoritos[1]).toMatchObject({ agotado: true, motivoNoComprable: "agotado", stockTotal: 0 });
    expect(r.favoritos[2]).toMatchObject({ fechaEstimada: "2027-03-15" });
  });

  it("lo de hoy manda entero: no sobreviven datos viejos de la foto (comprable, últimas piezas)", () => {
    const guardados = [tarjeta("a", { comprable: false, agotado: true, stockTotal: 2, nombre: "Nombre viejo" })];
    const frescos = [tarjeta("a", { stockTotal: 9, nombre: "Nombre nuevo" })];
    const r = fusionarFavoritos(guardados, frescos);
    expect(r.favoritos).toEqual(frescos);
    expect(r.favoritos[0].comprable).toBeUndefined();
  });

  it("quita los que ya no están en la BD y devuelve cuántos", () => {
    const guardados = [tarjeta("a"), tarjeta("desactivado"), tarjeta("b"), tarjeta("borrado")];
    const frescos = [tarjeta("b"), tarjeta("a")];
    const r = fusionarFavoritos(guardados, frescos);
    expect(r.favoritos.map((p) => p.id)).toEqual(["a", "b"]);
    expect(r.quitados).toBe(2);
  });

  it("si la BD no trae ninguno, la lista queda vacía", () => {
    const r = fusionarFavoritos([tarjeta("a")], []);
    expect(r).toEqual({ favoritos: [], quitados: 1 });
  });

  it("uno que entró mientras se leía la BD (no se pidió) se queda tal cual y no cuenta como quitado", () => {
    // Se pidieron a y b; mientras tanto la clienta tocó ♡ en «nuevo» desde el catálogo.
    const actuales = [tarjeta("nuevo", { precio: "999.00" }), tarjeta("a"), tarjeta("b")];
    const frescos = [tarjeta("a", { precio: "500.00" })];
    const r = fusionarFavoritos(actuales, frescos, ["a", "b"]);
    expect(r.favoritos.map((p) => [p.id, p.precio])).toEqual([
      ["nuevo", "999.00"],
      ["a", "500.00"],
    ]);
    expect(r.quitados).toBe(1); // solo b, que sí se pidió y ya no está
  });
});

describe("avisoFavoritosQuitados (B2 T12)", () => {
  it("sin quitados no hay aviso", () => {
    expect(avisoFavoritosQuitados(0)).toBeNull();
  });

  it("uno: «1 de tus favoritos ya no está disponible y lo quitamos de tu lista.»", () => {
    expect(avisoFavoritosQuitados(1)).toBe("1 de tus favoritos ya no está disponible y lo quitamos de tu lista.");
  });

  it("varios, en plural", () => {
    expect(avisoFavoritosQuitados(3)).toBe("3 de tus favoritos ya no están disponibles y los quitamos de tu lista.");
  });
});

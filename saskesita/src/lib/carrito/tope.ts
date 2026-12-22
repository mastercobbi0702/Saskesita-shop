import { LIMITE_PIEZAS_PEDIDO, TOPE_CANTIDAD_PREVENTA } from "@/lib/constantes";
import type { ArticuloCarrito } from "./tipos";

/**
 * B2 T7 · Tope de piezas del carrito (T&C 3.7). Funciones puras: el contexto
 * del carrito las usa y las pruebas unitarias las cubren sin React.
 *  - Cada renglón: hasta su stock (contado) o `TOPE_CANTIDAD_PREVENTA`.
 *  - Todo el pedido: hasta `LIMITE_PIEZAS_PEDIDO` (= `LIMITE_PIEZAS_EXCEDIDO`
 *    de crear_pedido). Si algo no cupo, `topado` y el carrito avisa.
 */
export const AVISO_TOPE_PIEZAS = `Cada pedido puede llevar hasta ${LIMITE_PIEZAS_PEDIDO} piezas.`;

export interface CambioCarrito {
  articulos: ArticuloCarrito[];
  /** true si el tope del pedido dejó fuera alguna pieza. */
  topado: boolean;
}

/** Cantidad dentro del tope del renglón (mínimo 1). */
export function acotarRenglon(
  articulo: { esPreventa: boolean; stockMax: number },
  cantidad: number,
): number {
  const tope = articulo.esPreventa ? TOPE_CANTIDAD_PREVENTA : Math.max(1, articulo.stockMax);
  return Math.max(1, Math.min(cantidad, tope));
}

const piezas = (articulos: ArticuloCarrito[], sin?: string) =>
  articulos.reduce((s, a) => (a.varianteId === sin ? s : s + a.cantidad), 0);

/** Agrega `cantidad` piezas (o suma al renglón que ya existe). */
export function agregarAlCarrito(
  articulos: ArticuloCarrito[],
  articulo: Omit<ArticuloCarrito, "cantidad">,
  cantidad: number,
): CambioCarrito & { agregadas: number } {
  const i = articulos.findIndex((a) => a.varianteId === articulo.varianteId);
  const antes = i >= 0 ? articulos[i].cantidad : 0;
  const quiere = acotarRenglon(articulo, antes + cantidad);
  const cabe = LIMITE_PIEZAS_PEDIDO - piezas(articulos, articulo.varianteId);
  const queda = Math.min(quiere, cabe);
  const topado = queda < quiere;
  if (queda <= antes) {
    // No cupo ni una pieza más: el renglón (si existe) se queda como estaba.
    return { articulos, topado, agregadas: 0 };
  }
  const nuevo: ArticuloCarrito =
    i >= 0 ? { ...articulos[i], ...articulo, cantidad: queda } : { ...articulo, cantidad: queda };
  const siguiente = i >= 0 ? articulos.map((a, k) => (k === i ? nuevo : a)) : [...articulos, nuevo];
  return { articulos: siguiente, topado, agregadas: queda - antes };
}

/** Fija la cantidad de un renglón, dentro de su tope y del tope del pedido. */
export function cambiarCantidadEnCarrito(
  articulos: ArticuloCarrito[],
  varianteId: string,
  cantidad: number,
): CambioCarrito {
  const i = articulos.findIndex((a) => a.varianteId === varianteId);
  if (i < 0) return { articulos, topado: false };
  const a = articulos[i];
  const quiere = acotarRenglon(a, cantidad);
  const cabe = LIMITE_PIEZAS_PEDIDO - piezas(articulos, varianteId);
  const queda = Math.max(1, Math.min(quiere, cabe));
  const topado = quiere > cabe;
  if (queda === a.cantidad) return { articulos, topado };
  return { articulos: articulos.map((x, k) => (k === i ? { ...x, cantidad: queda } : x)), topado };
}

/**
 * Recorta un carrito guardado con más de `LIMITE_PIEZAS_PEDIDO` piezas (pestaña
 * vieja o localStorage editado), desde el último renglón. Sin exceso, el mismo arreglo.
 */
export function acotarPedido(articulos: ArticuloCarrito[]): CambioCarrito {
  if (piezas(articulos) <= LIMITE_PIEZAS_PEDIDO) return { articulos, topado: false };
  let resto = LIMITE_PIEZAS_PEDIDO;
  const siguiente: ArticuloCarrito[] = [];
  for (const a of articulos) {
    const cantidad = Math.min(a.cantidad, resto);
    if (cantidad <= 0) continue;
    resto -= cantidad;
    siguiente.push(cantidad === a.cantidad ? a : { ...a, cantidad });
  }
  return { articulos: siguiente, topado: true };
}

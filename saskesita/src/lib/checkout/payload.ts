import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { anticipoParaEnviar, type Resumen } from "@/lib/checkout/resumen";
import type { EntradaPedido, ItemPedido } from "@/lib/datos/acciones-pedido";

/**
 * B2 T6 · A/H1 (T&C 3.2): «el precio que aceptas es el que pagas». El checkout
 * manda lo que vio la clienta —el precio de cada renglón, el anticipo mínimo de
 * la preventa y las cifras del resumen— y `crear_pedido` (0046) lo compara al
 * centavo (D8): si algo cambió, `PRECIO_CAMBIO` y no se crea el pedido.
 */
const aCentavos = (n: number) => Math.round(n * 100) / 100;
const esNumero = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** Renglones y cifras del resumen, tal como los recibe `crearPedidoAction`. */
export function armarPedido(
  resumen: Pick<Resumen, "total" | "hoy" | "aPagar" | "preventa">,
  articulos: ArticuloCarrito[],
): Pick<EntradaPedido, "items" | "esperado"> {
  return {
    items: articulos.map((a) => {
      const r = resumen.preventa.find((p) => p.varianteId === a.varianteId);
      return {
        varianteId: a.varianteId,
        cantidad: a.cantidad,
        // El precio con el que se calculó el resumen (centavos, como `calcularResumen`).
        precio: aCentavos(a.precio),
        // Solo si supera el mínimo (§3.8); null = el mínimo que calcula la BD.
        anticipo: r ? anticipoParaEnviar(r) : null,
        ...(r ? { anticipoMinimo: r.minimo } : {}),
      };
    }),
    esperado: {
      total: aCentavos(resumen.total),
      hoy: aCentavos(resumen.hoy),
      aPagar: aCentavos(resumen.aPagar),
    },
  };
}

/**
 * `items` y `esperado` del payload de `crear_pedido`: en snake_case y
 * redondeados a centavos (la BD rechaza más de 2 decimales en el anticipo y
 * compara al centavo). Lo que falta no viaja y la BD no lo compara.
 */
export function paraCrearPedido(e: { items: ItemPedido[]; esperado?: EntradaPedido["esperado"] | null }) {
  return {
    items: e.items.map((i) => ({
      variante_id: i.varianteId,
      cantidad: Math.max(1, Math.floor(i.cantidad)),
      ...(esNumero(i.precio) ? { precio: aCentavos(i.precio) } : {}),
      ...(esNumero(i.anticipo) ? { anticipo: aCentavos(i.anticipo) } : {}),
      ...(esNumero(i.anticipoMinimo) ? { anticipo_minimo: aCentavos(i.anticipoMinimo) } : {}),
    })),
    ...(e.esperado
      ? {
          esperado: {
            total: aCentavos(e.esperado.total),
            hoy: aCentavos(e.esperado.hoy),
            a_pagar: aCentavos(e.esperado.aPagar),
          },
        }
      : {}),
  };
}

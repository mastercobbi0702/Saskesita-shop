"use server";

import { leerVariantesFrescas, sonIdsDeCarrito } from "@/lib/datos/carrito-fresco";
import { capturarError } from "@/lib/observabilidad";
import type { VarianteFresca } from "@/lib/carrito/refresco";

export type ResultadoRefresco = { ok: true; frescos: VarianteFresca[] } | { ok: false };

/**
 * B2 T7 · A/H1 · El carrito pide lo que hoy dice la BD de sus piezas (precio,
 * stock, anticipo, fecha). Pública: solo datos de catálogo, nada personal. Ids
 * que no son UUID o más de 20: `ok:false`. Si falla, el checkout sigue: la red
 * es `crear_pedido` (PRECIO_CAMBIO, SIN_STOCK…). No invalida ninguna caché.
 */
export async function refrescarCarritoAction(ids: string[]): Promise<ResultadoRefresco> {
  if (!sonIdsDeCarrito(ids)) return { ok: false };
  try {
    return { ok: true, frescos: await leerVariantesFrescas(ids) };
  } catch (e) {
    capturarError("carrito.refresco_fallo", e, { piezas: ids.length });
    return { ok: false };
  }
}

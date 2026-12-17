"use server";

import { leerVariantesFrescas, sonIdsDeCarrito } from "@/lib/datos/carrito-fresco";
import { tarjetasPorIds } from "@/lib/datos/catalogo";
import { capturarError } from "@/lib/observabilidad";
import { MAX_IDS_FAVORITOS } from "@/lib/favoritos/refresco";
import type { VarianteFresca } from "@/lib/carrito/refresco";
import type { Producto } from "@/components/tienda/TarjetaProducto";

export type ResultadoRefresco = { ok: true; frescos: VarianteFresca[] } | { ok: false };
export type ResultadoFavoritos = { ok: true; frescos: Producto[] } | { ok: false };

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

/**
 * B2 T12 · CAT-08/6 · La lista de favoritos pide las tarjetas de hoy de sus
 * productos (precio, stock, foto, fecha). Pública: solo datos de catálogo. Si no
 * es una lista de hasta `MAX_IDS_FAVORITOS` textos: `ok:false`. Si falla, la
 * lista se queda como estaba (la ficha y `crear_pedido` siguen diciendo lo
 * cierto). No invalida caché.
 */
export async function refrescarFavoritosAction(ids: string[]): Promise<ResultadoFavoritos> {
  if (!Array.isArray(ids) || ids.length > MAX_IDS_FAVORITOS || !ids.every((id) => typeof id === "string")) {
    return { ok: false };
  }
  try {
    return { ok: true, frescos: await tarjetasPorIds(ids) };
  } catch (e) {
    capturarError("favoritos.refresco_fallo", e, { productos: ids.length });
    return { ok: false };
  }
}

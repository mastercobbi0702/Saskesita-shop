import type { Producto } from "@/components/tienda/TarjetaProducto";

/**
 * B2 T12 · CAT-08/6 · Pone al día la lista de favoritos guardada en
 * localStorage con lo que hoy dice la BD (`tarjetasPorIds`). Puro: lo usa
 * `/favoritos` a través de `sincronizar` del contexto, así solo pesa ahí.
 */

/** Cuántas tarjetas pide cada llamada a la BD (tope de `tarjetasPorIds`). */
export const MAX_IDS_FAVORITOS = 100;

export interface RefrescoFavoritos {
  favoritos: Producto[];
  quitados: number;
}

/**
 * Conserva el orden de la clienta y cambia cada tarjeta por la de hoy entera
 * (precio, agotado, motivo, foto, fecha, nombre, piezas…). Las que la BD ya no
 * trae (desactivadas o borradas) se quitan y se cuentan.
 */
export function fusionarFavoritos(guardados: Producto[], frescos: Producto[]): RefrescoFavoritos {
  const porId = new Map(frescos.map((p) => [p.id, p]));
  const favoritos: Producto[] = [];
  for (const g of guardados) {
    const f = porId.get(g.id);
    if (f) favoritos.push(f);
  }
  return { favoritos, quitados: guardados.length - favoritos.length };
}

/** El aviso a la clienta cuando se quitaron favoritos; null si no se quitó ninguno. */
export function avisoFavoritosQuitados(n: number): string | null {
  if (n <= 0) return null;
  return n === 1
    ? "1 de tus favoritos ya no está disponible y lo quitamos de tu lista."
    : `${n} de tus favoritos ya no están disponibles y los quitamos de tu lista.`;
}

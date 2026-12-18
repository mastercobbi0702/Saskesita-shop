/**
 * Notas de `movimientos_inventario` para «Últimos movimientos» de Inventario (B4 T11).
 * Las RPC escriben claves internas que la BD vuelve a comparar tal cual (por ejemplo,
 * `reposicion_cancelacion` netea lo ya repuesto): no se cambian en la BD, solo se
 * traducen al mostrarlas. La nota libre del personal sale igual.
 */
export const NOTAS_MOVIMIENTO: Record<string, string> = {
  ajuste_manual_editor: "Cambio de stock en el editor del producto",
  reposicion_cancelacion: "Volvió al inventario desde un pedido cancelado o devuelto",
  reposicion_reembolso: "Volvió al inventario por un pago reembolsado",
  en_camino_cancelado: "Pedido cancelado en camino: no cuenta hasta que el paquete vuelva",
  devolucion_con_dano: "Devolución con daño: no vuelve a la venta",
  // B4-bis T18 (0048 §13): la pieza nueva de una reclamación (T&C 7.3).
  reposicion_pieza: "Salió para reponer la pieza de una reclamación",
};

/** El texto de la nota para el panel; null sin nota. */
export function textoNotaMovimiento(nota: string | null): string | null {
  if (!nota) return null;
  return Object.hasOwn(NOTAS_MOVIMIENTO, nota) ? NOTAS_MOVIMIENTO[nota] : nota;
}

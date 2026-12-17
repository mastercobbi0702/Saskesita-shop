/**
 * Textos de pago de la ficha de producto (D/H12). Una preventa no se paga
 * contra entrega: la BD lo rechaza (crear_pedido, 0040) y el texto legal §3
 * dice que las preventas se apartan por transferencia (o Mercado Pago). Solo
 * la pieza de contado ofrece contra entrega.
 */

/** «Pago seguro: …» de la ficha según el tipo de producto y si hay Mercado Pago. */
export function textoPagoSeguro({ esPreventa, mpActivo }: { esPreventa: boolean; mpActivo: boolean }): string {
  if (esPreventa) return mpActivo ? "transferencia o Mercado Pago" : "transferencia";
  return mpActivo ? "tarjeta, MSI o transferencia" : "transferencia o pago contra entrega";
}

/** ¿La ficha puede ofrecer pagar contra entrega? Nunca en una preventa. */
export function muestraContraEntrega(esPreventa: boolean): boolean {
  return !esPreventa;
}

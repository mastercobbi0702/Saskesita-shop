/**
 * Lo que se le ofrece a la clienta al registrar «Ya volvió» o «No volvió» del
 * paquete de una preventa cancelada con su paquete en camino (B6 T10; T&C 7.4 y
 * 8.7): lo que pagó por la preventa y, solo si el pedido pagó envío, el envío
 * (registrar_regreso_paquete, 0049, ofrece el envío si `envio_costo > 0`).
 * B7 T0 (3): con el envío gratis, el panel no promete «y el envío». Puro y sin
 * "use client": lo usan la ficha del pedido (servidor) y CancelarPedido.
 */
export function seOfreceAlVolver(envioCosto: number): string {
  return envioCosto > 0 ? "lo que pagó por la preventa y el envío" : "lo que pagó por la preventa";
}

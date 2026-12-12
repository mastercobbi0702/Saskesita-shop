import type { MetodoPago, Paqueteria } from "@/types/database";

/**
 * Tarifa de envío por piezas (decisión 8; spec pedido confiable A.5). Espejo
 * exacto del cálculo de `crear_pedido` (0036 §B1) y de `_tarifa_envio`:
 *  - contra entrega en Acapulco: sin envío;
 *  - subtotal (antes de cupón) igual o mayor al umbral: envío gratis;
 *  - desde 4 piezas (existencia y preventa juntas): `tarifas_envio_desde_4`;
 *    de 1 a 3, `tarifas_envio`.
 * La prueba `tests/integracion/checkout-espejo.test.ts` la compara contra la BD.
 */
export interface EntradaEnvio {
  tarifas: Record<Paqueteria, number>;
  tarifasDesde4: Partial<Record<Paqueteria, number>>;
  umbral: number;
  paqueteria: Paqueteria;
  piezas: number;
  subtotal: number;
  metodo: MetodoPago;
}

export function calcularEnvio(e: EntradaEnvio): number {
  if (e.metodo === "contra_entrega" || e.subtotal >= e.umbral) return 0;
  // Mientras la dueña no capture la tarifa desde 4, se cobra la de 1 a 3, igual que `_tarifa_envio`.
  const desde4 = e.piezas >= 4 ? e.tarifasDesde4[e.paqueteria] : undefined;
  return desde4 ?? e.tarifas[e.paqueteria] ?? 0;
}

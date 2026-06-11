import type { EstadoPedido, Paqueteria } from "@/types/database";

/**
 * Constantes y helpers de envío/estados de pedido (módulo puro, sin acceso a
 * servidor). Vive aparte de las Server Actions porque un archivo `"use server"`
 * solo puede exportar funciones async.
 */

/** Paqueterías válidas (enum `paqueteria` de Postgres). */
export const PAQUETERIAS: Paqueteria[] = ["estafeta", "fedex", "correos"];

/**
 * Transiciones de estado permitidas en la gestión de pedidos/envíos.
 * Flujo principal: pagado → en_preparacion → enviado → en_reparto → entregado.
 * Casi cualquier estado operativo puede cancelarse; no se "resucita" un pedido
 * entregado o cancelado.
 */
export const TRANSICIONES: Record<EstadoPedido, EstadoPedido[]> = {
  pendiente_pago: ["cancelado"],
  por_validar: ["cancelado"],
  preventa_anticipo: ["en_preparacion", "cancelado"],
  pagado: ["en_preparacion", "enviado", "cancelado"],
  en_preparacion: ["enviado", "cancelado"],
  enviado: ["en_reparto", "entregado", "cancelado"],
  en_reparto: ["entregado", "cancelado"],
  entregado: [],
  cancelado: [],
};

/** Indica si se puede pasar de `desde` a `hacia`. */
export function transicionPermitida(
  desde: EstadoPedido,
  hacia: EstadoPedido,
): boolean {
  return TRANSICIONES[desde]?.includes(hacia) ?? false;
}

/** Estados a los que se puede mover un pedido dado su estado actual. */
export function estadosSiguientes(desde: EstadoPedido): EstadoPedido[] {
  return TRANSICIONES[desde] ?? [];
}

/**
 * Estados de "salida" del pedido: a partir de aquí se prepara/envía la
 * mercancía. Antes de entrar en ellos hay que exigir que la preventa esté
 * liquidada (sin saldo pendiente), porque después ya va en camino al cliente.
 */
const ESTADOS_DE_SALIDA: EstadoPedido[] = ["en_preparacion", "enviado"];

/** ¿El paso a este estado implica preparar/enviar mercancía? */
export function requiereSaldoLiquidado(hacia: EstadoPedido): boolean {
  return ESTADOS_DE_SALIDA.includes(hacia);
}

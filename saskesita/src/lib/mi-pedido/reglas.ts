/**
 * Reglas de «Mi pedido» que la pantalla debe repetir tal cual las aplica la BD
 * (0036 §D y §E). Puras, para probarlas sin la pantalla.
 */
import type { MixtoAtrasado, OpcionCompensacion, PagoMiPedido } from "./tipos";

/**
 * ¿Pide código `elegir_compensacion`? El reembolso, siempre (queda atado a la
 * CLABE); el resto, solo por enlace; «esperar», nunca (§9.6). No se decide con
 * `requiere_codigo` de `mi_pedido`: es un solo booleano y no distingue estos casos.
 */
export function necesitaCodigo(opcion: OpcionCompensacion, porSesion: boolean): boolean {
  return opcion === "reembolso" || (opcion !== "esperar" && !porSesion);
}

/** ¿Ya pasó este instante? (`ahora` en ms; por omisión, el de este momento). */
export function haVencido(iso: string | null, ahora: number = Date.now()): boolean {
  return iso !== null && Date.parse(iso) < ahora;
}

/**
 * ¿Se ofrece elegir entre esperar y enviar ya lo de existencia? Sin cargo, o con
 * un cargo pendiente que ya venció y el cron aún no cierra (A.1.1): el pago
 * vigente dejó de ser ese cargo, así que la clienta puede pedirlo de nuevo.
 */
export function ofreceMixto(m: MixtoAtrasado | null, ahora: number = Date.now()): m is MixtoAtrasado {
  if (!m) return false;
  return !m.cargo || (m.cargo.estado === "pendiente" && haVencido(m.cargo.vence_en, ahora));
}

/**
 * Lo que faltó en el último comprobante, si se rechazó por «monto incompleto» (0047 §9,
 * B3-bis T21); 0 en cualquier otro caso.
 */
export function faltanteDe(pago: PagoMiPedido): number {
  const ultima = pago.rondas_previas.at(-1);
  return ultima?.estado === "rechazado" ? Number(ultima.faltante ?? 0) : 0;
}

/**
 * Lo que la clienta debe transferir ahora (B3-bis T22): con dinero de menos, solo lo que
 * falta; si no, el monto del pago. Toda la pantalla pide esta misma cifra.
 */
export function porPagarAhora(pago: PagoMiPedido): number {
  const f = faltanteDe(pago);
  return f > 0 ? f : pago.monto;
}

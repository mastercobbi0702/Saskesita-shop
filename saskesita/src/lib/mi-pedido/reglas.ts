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

/** Una ronda ya revisada (o una fila de `comprobantes`): lo que la regla de «lo que falta» mira. */
export interface RondaRevisada {
  ronda: number;
  /** Solo cuentan las rechazadas; sin estado (el historial del panel solo trae rechazadas), también. */
  estado?: string;
  faltante: number | null;
}

/**
 * Regla única de «lo que falta» (B3-bis T23): la ronda rechazada más reciente que tenga
 * `faltante` (de «monto incompleto»), aunque después haya rondas rechazadas por otro motivo;
 * si una posterior también fue de «monto incompleto», manda la suya. Sin ninguna así, null.
 * No depende del orden: sirve igual con las rondas de `mi_pedido` y con filas de comprobantes.
 * La usan «Mi pedido», los correos de pago (al enviarse, `src/lib/avisos/faltante.ts`) y el panel.
 */
export function rondaConFaltante<T extends RondaRevisada>(rondas: readonly T[]): T | null {
  let vigente: T | null = null;
  for (const r of rondas) {
    if ((r.estado ?? "rechazado") !== "rechazado" || !(Number(r.faltante ?? 0) > 0)) continue;
    if (!vigente || r.ronda > vigente.ronda) vigente = r;
  }
  return vigente;
}

/** Lo que falta del pago según la regla única (B3-bis T23); 0 si no falta nada. */
export function faltanteVigente(rondas: readonly RondaRevisada[]): number {
  return Number(rondaConFaltante(rondas)?.faltante ?? 0);
}

/** Lo que falta del pago vigente de «Mi pedido» (0047 §9 y la regla única de B3-bis T23). */
export function faltanteDe(pago: PagoMiPedido): number {
  return faltanteVigente(pago.rondas_previas);
}

/**
 * Lo que la clienta debe transferir ahora (B3-bis T22): con dinero de menos, solo lo que
 * falta; si no, el monto del pago. Toda la pantalla pide esta misma cifra.
 */
export function porPagarAhora(pago: PagoMiPedido): number {
  const f = faltanteDe(pago);
  return f > 0 ? f : pago.monto;
}

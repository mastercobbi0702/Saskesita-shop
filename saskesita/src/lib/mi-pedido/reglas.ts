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
  /**
   * B4 T14 (0048 §10.0): lo que llegó en esa ronda de «monto incompleto», fijado al rechazarla
   * (`comprobantes.recibido`). No depende del monto vigente del pago, que una revocación baja.
   * Las rondas de `mi_pedido` no lo traen.
   */
  recibido?: number | null;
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

/**
 * Lo que ya llegó de un pago sin aprobar según la regla única (B4 T14): el `recibido` de la
 * ronda vigente de «monto incompleto»; 0 sin ella. Espejo de `_recibido_de_pago` (0048 §10.1).
 */
export function recibidoVigente(rondas: readonly RondaRevisada[]): number {
  return Math.max(0, Number(rondaConFaltante(rondas)?.recibido ?? 0));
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

/**
 * B4 T14 (revisión; T&C 4.7): con lo recibido de un pago incompleto ya ofrecido, elegir cómo
 * recibirlo (reembolso o saldo a favor) saca ese dinero del pago: para reactivar el pedido
 * tendría que transferir el total (aprobar_revision, 0048 §10.3). Se le dice antes de elegir, en
 * el correo cancelado_plazo y en «Mi pedido». Texto nuevo, no del documento legal: queda como
 * pregunta para el abogado.
 */
export const ELEGIR_CIERRA_REACTIVAR =
  "Si todavía quieres tu pedido, no elijas: si eliges, ese dinero ya no cuenta para reactivarlo y tendrías que transferirnos el total.";

/**
 * ¿Esta compensación lleva la advertencia de `ELEGIR_CIERRA_REACTIVAR`? Solo la de lo recibido
 * («pago_incompleto») de un pedido cancelado por plazo mientras sigue la ventana del tardío y si
 * de verdad se reactivaría (B4-bis T15): `reactivable` es la guarda de aprobar_revision
 * (`_pedido_reactivable` de la 0048; falso si ya devolvió el saldo a favor o el cupón aplicados).
 * El correo cancelado_plazo y la oferta de lo recibido leen el mismo `reactivable` de la BD.
 */
export function elegirCierraReactivar(
  causa: string,
  cancelacion: { origen: string | null; tardio_hasta: string | null } | null,
  reactivable: boolean,
  ahora: number = Date.now(),
): boolean {
  return (
    causa === "pago_incompleto" &&
    reactivable &&
    cancelacion?.origen === "plazo" &&
    cancelacion.tardio_hasta !== null &&
    !haVencido(cancelacion.tardio_hasta, ahora)
  );
}

import type { ModoAprobacion } from "@/lib/datos/acciones-revision";
import { pesos } from "@/lib/formato";

/**
 * Motivos frecuentes de rechazo (spec panel-hoy §3); el texto es el que lee la clienta.
 * `incompleto`: el chip también marca «Falta dinero (no gasta un intento)» de 3i, porque un pago de
 * menos se rechaza como `monto_incompleto` (pedido-confiable A.5, COH-19) y no le gasta a la
 * clienta uno de sus 3 intentos.
 */
export const MOTIVOS_RECHAZO: { chip: string; texto: string; incompleto?: boolean }[] = [
  {
    chip: "No se ve la referencia",
    texto: "No se alcanza a ver la referencia o la clave de rastreo de la transferencia.",
  },
  {
    chip: "El monto no coincide",
    texto: "El monto del comprobante no coincide con el de tu pedido.",
    incompleto: true,
  },
  { chip: "No es de esta cuenta", texto: "La transferencia no se hizo a la cuenta de Saskesita." },
  // B3 T10 (A/H2): lo que antes se cerraba sin aviso ahora se rechaza y la clienta lee el motivo.
  // B3-bis T19: ningún motivo ordena subir otro; la frase que lo rodea en «Mi pedido» y en el
  // correo ya dice si todavía puede subir o, sin intentos, que escriba por WhatsApp.
  {
    chip: "No aparece en mi cuenta",
    texto: "La transferencia no aparece en nuestra cuenta. Revisa con tu banco que se haya completado.",
  },
  { chip: "Es de otro pedido", texto: "Este comprobante ya lo usamos para otro pedido." },
];

/**
 * «La suma de la ronda» contra lo esperado. Los comprobantes no traen monto:
 * la suma es lo que la dueña captura como recibido.
 */
export function textoCuadre(esperado: number, recibido: number): string | null {
  if (!Number.isFinite(recibido) || recibido <= 0) return null;
  const dif = Math.round((recibido - esperado) * 100) / 100;
  if (dif === 0) return "✓ Cuadra con lo esperado.";
  return dif < 0
    ? `No cuadra: faltan ${pesos(-dif)}.`
    : `No cuadra: sobran ${pesos(dif)} (se le ofrece como pago de más).`;
}

/** El role="status" tras la recarga: compensar cancela el pedido y nace una compensación, no se aprueba. */
export function avisoAprobacion(modo: ModoAprobacion, numero: string): string {
  return modo === "registrar_y_compensar" ? `Pago registrado y compensado ${numero}` : `Aprobado ${numero}`;
}

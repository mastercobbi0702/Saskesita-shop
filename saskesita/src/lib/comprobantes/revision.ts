import { enlaceWhatsApp } from "@/lib/contacto";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { rondaConFaltante, type RondaRevisada } from "@/lib/mi-pedido/reglas";
import type { ConceptoPago } from "@/types/database";

/**
 * Reglas puras de la pantalla «Comprobantes» (spec pedido confiable §8.1).
 * `ahora` es parámetro para poder probarlas; en la página se toma la hora real.
 */

const HORA = 3_600_000;

export type Semaforo = "normal" | "ambar" | "rojo";

/** Ámbar a más de 24 h y rojo a más de 48 h desde la primera subida de la ronda. */
export function semaforoRonda(desdeIso: string, ahora: number = Date.now()): Semaforo {
  const horas = (ahora - Date.parse(desdeIso)) / HORA;
  if (horas > 48) return "rojo";
  return horas > 24 ? "ambar" : "normal";
}

const CONCEPTO: Record<ConceptoPago, string> = {
  completo: "Pago de pedido",
  anticipo: "Anticipo de preventa",
  saldo: "Saldo de preventa",
  envio_extra: "Envío de lo de existencia",
};

export function etiquetaConcepto(concepto: ConceptoPago): string {
  return CONCEPTO[concepto];
}

/**
 * «Intento n de 3», y «Sin intentos» desde el 3.er rechazo: la clienta ya no puede
 * subir (B3 T12, V10). Las rondas por monto incompleto no cuentan; lo resuelve la vista.
 */
export function intentoDe(rondasRechazadas: number): string {
  return rondasRechazadas >= 3 ? "Sin intentos" : `Intento ${rondasRechazadas + 1} de 3`;
}

/**
 * Pago inicial (contado o anticipo) sin intentos: el único que lleva la marca «Me
 * escribió a tiempo» y la espera de 72 h tras el plazo (0047, D2 y D3). El saldo
 * de una preventa lo vence otro proceso.
 */
export function inicialSinIntentos(f: { sin_subida: boolean; concepto: ConceptoPago }): boolean {
  return f.sin_subida && (f.concepto === "completo" || f.concepto === "anticipo");
}

/**
 * B3-bis T23 · Lo que se espera de una ronda cuando un rechazo anterior fue de «monto incompleto»
 * (regla única de «lo que falta», la de «Mi pedido» y los correos): el resto, no el total del
 * pago. `null` si no falta dinero (se espera el monto del pago).
 */
export function restoDeRonda(f: {
  monto: number;
  previas?: RondaRevisada[];
}): { monto: number; yaLlego: number; texto: string } | null {
  const r = rondaConFaltante(f.previas ?? []);
  if (!r) return null;
  const falta = Number(r.faltante);
  const yaLlego = Math.round((f.monto - falta) * 100) / 100;
  return {
    monto: falta,
    yaLlego,
    texto: `Se esperan ${pesos(falta)} (el resto; ya llegaron ${pesos(yaLlego)} en la ronda ${r.ronda})`,
  };
}

/** Los comprobantes de legado no tienen `mime`: se mira la extensión. */
export function esPdf(c: { mime: string | null; archivo_url: string | null }): boolean {
  return c.mime === "application/pdf" || (c.archivo_url ?? "").toLowerCase().endsWith(".pdf");
}

/**
 * Lo que el panel ya sabe de la guarda de reactivación (spec §3.6; la misma de
 * aprobar_revision en 3b): origen plazo, dentro de tardio_dias y no es saldo ni
 * envío extra. La ventana la mide la vista (`v_pagos_tardios.fuera_de_ventana`,
 * con el `tardio_dias` de Configuración), no el reloj del navegador; con la
 * clave ausente llega null y no se bloquea aquí. El resto (crédito devuelto,
 * compensación viva, renglones cancelados) lo decide la BD con NO_REACTIVABLE.
 */
export function motivoNoReactivable(f: {
  cancelado_origen: string | null;
  concepto: ConceptoPago;
  fuera_de_ventana: boolean | null;
}): string | null {
  if (f.cancelado_origen === "clienta") return "La clienta canceló: registra el pago y compénsalo.";
  if (f.cancelado_origen !== "plazo") return "Solo se reactiva un pedido cancelado por plazo.";
  if (f.concepto === "saldo") return "El saldo de una preventa no reactiva el pedido.";
  if (f.concepto === "envio_extra") return "El envío de lo de existencia no reactiva el pedido.";
  if (f.fuera_de_ventana === true) return "Ya pasó el plazo para reactivarlo desde la cancelación.";
  return null;
}

/**
 * Plazo que verá la clienta si se rechaza ahora: `greatest(vence_en, now() + 48 h)`.
 * shortcut: usa 48 h fijas (plazos.reintento_horas de 3a); si ese valor cambia en Configuración, leerlo de la config.
 */
export function plazoTrasRechazo(venceEn: string | null, ahora: number = Date.now()): Date {
  return new Date(Math.max(venceEn ? Date.parse(venceEn) : 0, ahora + 48 * HORA));
}

/**
 * Lo que la dueña lee antes de confirmar un rechazo. Un cargo de «envío de lo de
 * existencia» se cierra sin aviso si la preventa ya llegó o el pedido está
 * cancelado (0036 §G, 3d n.º 21): la BD decide; aquí solo se explica.
 * En un tardío, la 0047 §5 le manda a la clienta el motivo con su ventana de
 * `tardio_dias` (D8): puede subir otro si sigue en ella y le quedan intentos.
 */
export function avisoDelRechazo(
  f: { concepto: ConceptoPago; vence_en: string | null },
  tardio: boolean,
  ahora: number = Date.now(),
): string {
  const extra = f.concepto === "envio_extra";
  if (tardio) {
    return extra
      ? "Este cargo se cierra y la clienta no recibe aviso."
      : "La clienta recibe el motivo. Si sigue en su plazo de 7 días y le quedan intentos, puede subir otro.";
  }
  const plazo = fechaHoraPanel(plazoTrasRechazo(f.vence_en, ahora).toISOString());
  return extra
    ? `Si la preventa todavía no llega, tendrá hasta el ${plazo} para subir otro. Si ya llegó, este cargo se cierra y la clienta no recibe aviso.`
    : `Tendrá hasta el ${plazo} para subir otro.`;
}

/** WhatsApp del teléfono del pedido: los 10 dígitos de México llevan 52 delante. */
export function whatsappDe(telefono: string | null): string | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  return enlaceWhatsApp(digitos.length === 10 ? `52${digitos}` : digitos);
}

export function fechaHoraPanel(iso: string): string {
  return formatearInstante(iso, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

/**
 * Resultado de «Extender en bloque». La BD salta los pagos con un comprobante en
 * revisión (D-C) y los que ya no tienen horas que ampliar (D-A); `omitidos` solo
 * viene si 3b lo devuelve (hoy el RPC da un entero: los ampliados).
 */
export function textoResumenMasivo(datos: number | { ampliados: number; omitidos?: number }): string {
  const ampliados = typeof datos === "number" ? datos : datos.ampliados;
  const omitidos = typeof datos === "number" ? 0 : (datos.omitidos ?? 0);
  const base = ampliados === 1 ? "Se amplió 1 pago." : `Se ampliaron ${ampliados} pagos.`;
  return omitidos > 0
    ? `${base} Se omitieron ${omitidos}: tienen un comprobante en revisión o ya llegaron al tope de 7 días de ampliación.`
    : base;
}

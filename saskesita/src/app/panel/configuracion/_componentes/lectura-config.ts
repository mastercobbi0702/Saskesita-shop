/**
 * Formas de cada clave de `configuracion` y helpers de lectura tolerante del
 * jsonb (unknown → forma esperada). Módulo SIN `"use client"`: lo usa el Server
 * Component de la página para preparar los valores iniciales de los formularios.
 */

export interface TarifasEnvio {
  estafeta: number;
  fedex: number;
  correos: number;
}

export interface UmbralEnvioGratis {
  monto: number;
}

export interface DatosBancarios {
  banco: string;
  clabe: string;
  titular: string;
}

export interface Contacto {
  whatsapp: string;
  email: string;
  ciudad: string;
  facebook: string;
  instagram: string;
}

function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function aNumero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function aTexto(v: unknown): string {
  return typeof v === "string" ? v : "";
}

export function leerTarifasEnvio(v: unknown): TarifasEnvio {
  const o = esObjeto(v) ? v : {};
  return {
    estafeta: aNumero(o.estafeta),
    fedex: aNumero(o.fedex),
    correos: aNumero(o.correos),
  };
}

export function leerUmbral(v: unknown): UmbralEnvioGratis {
  const o = esObjeto(v) ? v : {};
  return { monto: aNumero(o.monto) };
}

export function leerDatosBancarios(v: unknown): DatosBancarios {
  const o = esObjeto(v) ? v : {};
  return {
    banco: aTexto(o.banco),
    clabe: aTexto(o.clabe),
    titular: aTexto(o.titular),
  };
}

export function leerContacto(v: unknown): Contacto {
  const o = esObjeto(v) ? v : {};
  return {
    whatsapp: aTexto(o.whatsapp),
    email: aTexto(o.email),
    ciudad: aTexto(o.ciudad),
    facebook: aTexto(o.facebook),
    instagram: aTexto(o.instagram),
  };
}

// ── Fase 3 (spec pedido confiable §8.7; mapa §3.4) ────────────────────────────

export { leerProveedor, leerTarifasDesde4, leerTiempos, leerTopeDescuento } from "@/lib/config/fase3";

export interface AvisosConfig {
  pausado: boolean;
  correos_tienda: string[];
}

export function leerAvisos(v: unknown): AvisosConfig {
  const o = esObjeto(v) ? v : {};
  return {
    pausado: o.pausado === true,
    correos_tienda: Array.isArray(o.correos_tienda)
      ? o.correos_tienda.filter((c): c is string => typeof c === "string")
      : [],
  };
}

export function leerHorario(v: unknown): { texto: string } {
  const o = esObjeto(v) ? v : {};
  return { texto: aTexto(o.texto) };
}

export interface InterruptoresPreventa {
  bono_activo: boolean;
  bono_pct: number;
  detector_retraso_activo: boolean;
}

export function leerInterruptores(v: unknown): InterruptoresPreventa {
  const o = esObjeto(v) ? v : {};
  return {
    bono_activo: o.bono_activo === true,
    bono_pct: aNumero(o.bono_pct),
    detector_retraso_activo: o.detector_retraso_activo === true,
  };
}

export interface ReglasLegales {
  regla: "retener" | "saldo_a_favor";
  legado: "retener" | "saldo_a_favor";
  tope: "todo_lo_adelantado" | "anticipo_minimo";
  envioExtraPagaClienta: boolean;
  consentimientoClabe: boolean;
  revocacionDescuentaEnvio: boolean;
}

export function leerReglasLegales(config: Record<string, unknown>): ReglasLegales {
  const plazos = esObjeto(config.plazos) ? config.plazos : {};
  const banderas = esObjeto(config.banderas_legales) ? config.banderas_legales : {};
  return {
    regla: config.preventa_no_liquidada === "retener" ? "retener" : "saldo_a_favor",
    legado: config.preventa_no_liquidada_legado === "retener" ? "retener" : "saldo_a_favor",
    tope: plazos.pena_preventa_tope === "anticipo_minimo" ? "anticipo_minimo" : "todo_lo_adelantado",
    envioExtraPagaClienta: plazos.envio_extra_lo_paga_clienta !== false,
    consentimientoClabe: banderas.consentimiento_expreso_clabe === true,
    revocacionDescuentaEnvio: banderas.revocacion_descuenta_envio === true,
  };
}

const ETIQUETA_PLAZO: Record<string, string> = {
  transferencia_horas: "Para subir el comprobante (horas)",
  recordatorio_horas_antes: "Recordatorio antes de vencer (horas)",
  reintento_horas: "Plazo nuevo tras un rechazo (horas)",
  contra_entrega_horas: "Apartado de contra entrega (horas corridas)",
  mercadopago_horas: "Para pagar con Mercado Pago (horas)",
  liquidar_dias: "Para liquidar una preventa (días)",
  recordatorio_liquidar_horas_antes: "Recordatorio antes de liquidar (horas)",
  gracia_liquidar_dias: "Gracia para liquidar (días)",
  tardio_dias: "Se acepta un pago tardío (días)",
  retraso_dias: "Retraso que abre la compensación (días)",
  enlace_dias: "Vigencia del enlace de «Mi pedido» (días)",
  max_rechazos: "Rechazos de comprobante permitidos",
  // Cuenta desde que vence el plazo (vence_en + 72 h, 0047 §4), no desde el último rechazo.
  sin_intentos_espera_horas: "Espera después de vencer el plazo, cuando ya no le quedan intentos (horas)",
  devolucion_envio_dias_habiles: "Para mandar una devolución (días hábiles)",
  reembolso_dias_habiles: "Para transferir un reembolso (días hábiles)",
  retraso_oferta_dias_habiles: "La propuesta de retraso sale sola (días hábiles)",
  // Claves de la 0036 que el brief no rotulaba: sin esto saldrían en crudo (snake_case) en la pantalla.
  llegada_sin_fecha_dias: "Llegada de una preventa sin fecha (días desde el pedido)",
  codigo_minutos: "Vigencia del código de «Mi pedido» (minutos)",
  max_en_revision: "Comprobantes en revisión a la vez",
  max_comprobantes: "Comprobantes permitidos por pago",
  subidas_dia_pago: "Subidas de comprobante por pago al día",
  cuota_subidas_dia: "Subidas de comprobante de toda la tienda al día",
  cuota_mb_dia: "Megabytes de comprobantes de toda la tienda al día",
};

/** Plazos de solo lectura (§8.7); las dos sub-claves legales van en «Reglas legales». */
export function leerPlazos(v: unknown): [string, string][] {
  const o = esObjeto(v) ? v : {};
  return Object.entries(o)
    .filter(([k]) => k !== "pena_preventa_tope" && k !== "envio_extra_lo_paga_clienta")
    .map(([k, valor]) => [ETIQUETA_PLAZO[k] ?? k, String(valor)]);
}

export function leerMercadoPago(v: unknown): { activo: boolean } {
  return { activo: esObjeto(v) && v.activo === true };
}

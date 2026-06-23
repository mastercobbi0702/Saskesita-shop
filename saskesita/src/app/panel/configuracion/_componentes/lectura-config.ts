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

export interface TextosLegales {
  aviso_privacidad: string;
  terminos: string;
  politica_preventa: string;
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

export function leerTextosLegales(v: unknown): TextosLegales {
  const o = esObjeto(v) ? v : {};
  return {
    aviso_privacidad: aTexto(o.aviso_privacidad),
    terminos: aTexto(o.terminos),
    politica_preventa: aTexto(o.politica_preventa),
  };
}

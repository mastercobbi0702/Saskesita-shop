/**
 * Marquesina de la portada (spec panel-hoy §5). Vive en
 * `configuracion.clave = 'portada'` como `{ marquesina: [{ texto, inicio_en, fin_en }] }`:
 * hasta 4 avisos de texto plano (React los escapa) de 1 a 90 caracteres, con
 * instantes opcionales. Módulo puro: lo usan la Server Action, el editor y el
 * lector de la tienda.
 */

export const MAX_AVISOS = 4;
export const MAX_TEXTO = 90;

export interface AvisoMarquesina {
  texto: string;
  inicio_en: string | null;
  fin_en: string | null;
}

export interface Portada {
  marquesina: AvisoMarquesina[];
}

/** `null` = sin fecha; `undefined` = fecha inválida. Normaliza a ISO UTC. */
function instante(v: unknown): string | null | undefined {
  if (v == null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : undefined;
}

export function validarPortada(valor: unknown): { ok: true; valor: Portada } | { ok: false; error: string } {
  const lista = typeof valor === "object" && valor !== null ? (valor as { marquesina?: unknown }).marquesina : undefined;
  if (!Array.isArray(lista)) return { ok: false, error: "La marquesina debe ser una lista de avisos." };
  if (lista.length > MAX_AVISOS) return { ok: false, error: `La marquesina lleva hasta ${MAX_AVISOS} avisos.` };

  const marquesina: AvisoMarquesina[] = [];
  for (const [i, a] of lista.entries()) {
    const n = i + 1;
    const o = typeof a === "object" && a !== null ? (a as Record<string, unknown>) : {};
    const texto = typeof o.texto === "string" ? o.texto.replace(/\s+/g, " ").trim() : "";
    if (texto.length < 1 || texto.length > MAX_TEXTO) {
      return { ok: false, error: `El aviso ${n} debe tener de 1 a ${MAX_TEXTO} caracteres.` };
    }
    const inicio = instante(o.inicio_en);
    const fin = instante(o.fin_en);
    if (inicio === undefined || fin === undefined) return { ok: false, error: `Las fechas del aviso ${n} no son válidas.` };
    // Las dos ya están en el mismo formato ISO: se comparan como texto.
    if (inicio && fin && fin <= inicio) {
      return { ok: false, error: `En el aviso ${n}, «hasta» debe ser después de «desde».` };
    }
    marquesina.push({ texto, inicio_en: inicio, fin_en: fin });
  }
  return { ok: true, valor: { marquesina } };
}

/** Textos vigentes en `ahora`. Un valor dañado no muestra nada (no rompe la tienda). */
export function avisosVigentes(valor: unknown, ahora: number = Date.now()): string[] {
  const r = validarPortada(valor);
  if (!r.ok) return [];
  return r.valor.marquesina
    .filter(
      (a) => (!a.inicio_en || Date.parse(a.inicio_en) <= ahora) && (!a.fin_en || ahora < Date.parse(a.fin_en)),
    )
    .map((a) => a.texto);
}

// shortcut: hora del Centro como UTC−6 fija (México quitó el horario de verano en 2022); si vuelve, usar Intl con America/Mexico_City.
const DESFASE_CENTRO_MS = 6 * 3_600_000;

/** «2026-12-01T09:00» (casilla datetime-local, hora del Centro) → instante ISO; vacío → null. */
export function deHoraCentro(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const ms = Date.parse(`${local}:00Z`);
  return Number.isFinite(ms) ? new Date(ms + DESFASE_CENTRO_MS).toISOString() : null;
}

/** Instante ISO → valor de la casilla datetime-local en hora del Centro; null → "". */
export function aHoraCentro(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? new Date(ms - DESFASE_CENTRO_MS).toISOString().slice(0, 16) : "";
}

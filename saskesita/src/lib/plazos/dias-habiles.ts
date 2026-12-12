import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyEnTienda } from "@/lib/checkout/entrega";

/**
 * Días hábiles del panel (spec pedido confiable A.2), espejo de
 * `dias_habiles_entre` y `_mas_dias_habiles` (0036 §A): hora del Centro, sin
 * sábados, domingos ni `dias_inhabiles`; el día del hecho no cuenta. Con
 * `soloFijos` solo son inhábiles los oficiales: así se cuentan los plazos de la
 * tienda (reembolsos, pagos de más, propuestas que salen solas). La prueba
 * `dias-habiles-espejo` compara este módulo contra la BD.
 */

/** fecha YYYY-MM-DD → ¿es oficial (`fijo`)? */
export type Inhabiles = Map<string, boolean>;

export function indiceInhabiles(dias: { fecha: string; fijo: boolean }[]): Inhabiles {
  return new Map(dias.map((d) => [d.fecha.slice(0, 10), d.fijo]));
}

function diaSiguiente(fecha: string): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

function esHabil(fecha: string, inhabiles: Inhabiles, soloFijos: boolean): boolean {
  const dia = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  if (dia === 0 || dia === 6) return false;
  const fijo = inhabiles.get(fecha);
  return fijo === undefined || (soloFijos && !fijo);
}

/** Días hábiles con fecha (hora del Centro) en (desde, hasta]. */
export function diasHabilesEntre(
  desde: string | Date,
  hasta: string | Date,
  inhabiles: Inhabiles,
  soloFijos = false,
): number {
  const fin = hoyEnTienda(new Date(hasta));
  let fecha = hoyEnTienda(new Date(desde));
  let n = 0;
  for (;;) {
    fecha = diaSiguiente(fecha);
    if (fecha > fin) return n;
    if (esHabil(fecha, inhabiles, soloFijos)) n++;
  }
}

/** 23:59:59 (hora del Centro) del n-ésimo día hábil después de `desde`. */
export function finDelDiaHabil(
  desde: string | Date,
  n: number,
  inhabiles: Inhabiles,
  soloFijos = false,
): Date {
  if (!Number.isInteger(n) || n < 0 || n > 366) {
    throw new RangeError(`finDelDiaHabil: n fuera de rango (${n})`);
  }
  let fecha = hoyEnTienda(new Date(desde));
  for (let k = 0; k < n; ) {
    fecha = diaSiguiente(fecha);
    if (esHabil(fecha, inhabiles, soloFijos)) k++;
  }
  // shortcut: el Centro es UTC−6 fijo desde 2022 (sin horario de verano); si volviera, sacar el desfase con Intl.
  return new Date(`${fecha}T23:59:59-06:00`);
}

/** `dias_inhabiles` con la sesión de quien mira (administradora o auxiliar); null si la lectura falla. */
export async function leerInhabiles(sb: SupabaseClient): Promise<Inhabiles | null> {
  const { data, error } = await sb.from("dias_inhabiles").select("fecha, fijo");
  if (error || !data) return null;
  return indiceInhabiles(data as { fecha: string; fijo: boolean }[]);
}

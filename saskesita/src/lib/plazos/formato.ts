import { formatearInstante } from "@/lib/fechas";

/**
 * Formato de plazos y fechas para la clienta (spec §1.6 y §4). Los instantes
 * (timestamptz) van en hora del Centro con su etiqueta; las fechas sin hora
 * (date) se formatean en UTC para no recorrerse un día.
 */

/** «dom 29 de nov, 6:40 p.m. (hora del Centro)». */
export function fechaHoraCentro(iso: string): string {
  const texto = formatearInstante(iso, {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${texto} (hora del Centro)`;
}

function deFecha(fecha: string, opciones: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("es-MX", { ...opciones, timeZone: "UTC" }).format(
    new Date(`${fecha.slice(0, 10)}T00:00:00Z`),
  );
}

/** «28 de noviembre de 2027» para una columna `date`. */
export function fechaDia(fecha: string): string {
  return deFecha(fecha, { day: "numeric", month: "long", year: "numeric" });
}

/** «marzo de 2027» (la clienta solo ve mes y año de una preventa). */
export function mesAnio(fecha: string): string {
  return deFecha(fecha, { month: "long", year: "numeric" });
}

/** ISO del instante más `dias` días corridos (p. ej. el fin de la gracia). */
export function masDias(iso: string, dias: number): string {
  return new Date(Date.parse(iso) + dias * 86_400_000).toISOString();
}

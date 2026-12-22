import { useSyncExternalStore } from "react";
import { hoyEnTienda } from "@/lib/checkout/entrega";

/** Un instante ISO como valor de datetime-local, en la hora de quien mira. */
export function aLocal(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

const sinSuscripcion = () => () => {};

/**
 * Ahora, como `max` de un datetime-local (fechas que ya pasaron; pendiente 3i n.º 3). En el
 * servidor no hay hora de quien mira: devuelve `undefined` y así la hidratación no se desajusta.
 */
export function useAhoraLocal(): string | undefined {
  return useSyncExternalStore(sinSuscripcion, () => aLocal(new Date().toISOString()), () => undefined);
}

/**
 * Hoy EN LA TIENDA (America/Mexico_City), como `max` de un calendario de solo fecha: la base compara
 * esas fechas con hoy en la tienda. La del navegador (`useAhoraLocal().slice(0, 10)`) dejaba elegir
 * «mañana» con el navegador adelantado (y la base lo rechazaba) y no dejaba elegir hoy con el
 * navegador atrasado (revisión de B7-bis T2). En el servidor, `undefined`, como useAhoraLocal.
 */
export function useHoyTienda(): string | undefined {
  return useSyncExternalStore(sinSuscripcion, () => hoyEnTienda(new Date()), () => undefined);
}

// B7-ter T2 ([6]): la fecha que se deja vacía («vacía = hoy») ya no la calcula el navegador
// (era `fechaOHoy`). B7-quater T1 ([8]): las acciones de cancelación la mandan nula y la pone la base,
// con su reloj y la fecha de la tienda (acciones-cancelacion.ts).

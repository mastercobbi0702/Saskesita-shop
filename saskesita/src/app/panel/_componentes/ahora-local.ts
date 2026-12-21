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

/**
 * La fecha escrita o, si se dejó vacía, la de hoy EN LA TIENDA (America/Mexico_City), que es con
 * la que la base la compara. La del navegador fallaba en la noche o con otra zona horaria: con el
 * navegador en UTC a las 01:43 del 21 mandaba el 21 cuando en la tienda aún es el 20, y la base
 * la rechazaba por futura (B7-bis T2).
 */
export function fechaOHoy(fecha: string, ahora: Date = new Date()): string {
  return fecha || hoyEnTienda(ahora);
}

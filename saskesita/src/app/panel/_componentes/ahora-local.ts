import { useSyncExternalStore } from "react";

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

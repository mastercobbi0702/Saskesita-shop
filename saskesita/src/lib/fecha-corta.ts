import { formatearInstante } from "@/lib/fechas";

/** Formatea una fecha ISO como "2 jun 2026" (es-MX), en la hora de la tienda. */
export function fechaCorta(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return formatearInstante(iso, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

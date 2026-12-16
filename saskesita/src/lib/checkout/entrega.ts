import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { ZONA_TIENDA } from "@/lib/fechas";
import type { MetodoPago, Paqueteria } from "@/types/database";

/**
 * Entrega estimada visible antes de pagar (LFPC 7 Bis y 53 fr. IV; A.5; copia
 * de docs/legal §4.2). Las fechas sin hora (YYYY-MM-DD) se manejan como
 * calendario puro en UTC para que no se recorran un día.
 */
export const NOMBRE_PAQUETERIA: Record<Paqueteria, string> = {
  estafeta: "Estafeta",
  fedex: "FedEx",
  correos: "Correos de México",
};

export interface TiemposEntrega {
  paqueteria: Partial<Record<Paqueteria, { min: number; max: number }>>;
  acapulco: string;
}

type ArticuloEntrega = Pick<ArticuloCarrito, "esPreventa" | "fechaEstimada">;

/** Hoy en hora del Centro, como YYYY-MM-DD. */
export function hoyEnTienda(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA_TIENDA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

// shortcut: solo salta sábados y domingos; los días de `dias_inhabiles` no son públicos. Es una estimación; si se pide exactitud, exponerlos en obtener_config_publica (Cambios propuestos, C6).
export function masDiasHabiles(fecha: string, n: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  for (let k = 0; k < n; ) {
    f.setUTCDate(f.getUTCDate() + 1);
    const dia = f.getUTCDay();
    if (dia !== 0 && dia !== 6) k++;
  }
  return f.toISOString().slice(0, 10);
}

const enUtc = (fecha: string) => new Date(`${fecha}T12:00:00Z`);

export function fechaLarga(fecha: string): string {
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(enUtc(fecha));
}

export function mesAnio(fecha: string): string {
  return new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(enUtc(fecha));
}

/** Mes y año de la preventa que llega más tarde; null si el carrito no trae fechas. */
export function llegadaEstimada(articulos: ArticuloEntrega[]): string | null {
  const fechas = articulos
    .filter((a) => a.esPreventa && a.fechaEstimada)
    .map((a) => a.fechaEstimada as string)
    .sort();
  return fechas.length ? mesAnio(fechas[fechas.length - 1]) : null;
}

export function entregaEstimada(e: {
  articulos: ArticuloEntrega[];
  metodo: MetodoPago;
  paqueteria: Paqueteria;
  tiempos: TiemposEntrega;
  hoy: string;
}): string | null {
  if (e.metodo === "contra_entrega") {
    const texto = e.tiempos.acapulco.trim();
    return texto ? `Entrega estimada en Acapulco: ${texto}.` : null;
  }
  const rango = e.tiempos.paqueteria[e.paqueteria];
  if (!rango) return null;
  const hayPreventa = e.articulos.some((a) => a.esPreventa);
  if (!hayPreventa) {
    return `Entrega estimada: entre el ${fechaLarga(masDiasHabiles(e.hoy, rango.min))} y el ${fechaLarga(masDiasHabiles(e.hoy, rango.max))} con ${NOMBRE_PAQUETERIA[e.paqueteria]}.`;
  }
  const llegada = llegadaEstimada(e.articulos) ?? "la fecha estimada de su ficha";
  if (e.articulos.every((a) => a.esPreventa)) {
    return `Entrega estimada: ${llegada} más el tiempo de pago de tu saldo y de ${rango.min} a ${rango.max} días hábiles de paquetería.`;
  }
  return `Tus piezas de existencia se envían junto con la preventa: entrega estimada ${llegada} más paquetería.`;
}

/**
 * Rango de días hábiles de paquetería para la ficha (Sección 3 §8): el menor
 * mínimo y el mayor máximo de las paqueterías capturadas; null si no hay.
 */
export function rangoEntrega(tiempos: TiemposEntrega | null): { min: number; max: number } | null {
  const rangos = Object.values(tiempos?.paqueteria ?? {}).filter(
    (r): r is { min: number; max: number } => !!r,
  );
  return rangos.length
    ? { min: Math.min(...rangos.map((r) => r.min)), max: Math.max(...rangos.map((r) => r.max)) }
    : null;
}

import { mesAnio } from "@/lib/checkout/entrega";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";
import type { MotivoNoComprable } from "@/lib/tienda/avisame";

/**
 * Qué etiqueta lleva una tarjeta (Sección 3 §6 y §7). El motivo de «no se
 * puede comprar» manda; después la preventa (con mes y año), las últimas
 * piezas (1 a 3) y, si no, «En existencia».
 */
export type EstadoTarjeta =
  | { tipo: "no_comprable"; motivo: MotivoNoComprable }
  | { tipo: "preventa"; llega: string | null }
  | { tipo: "ultimas"; piezas: number }
  | { tipo: "existencia" };

export function estadoTarjeta(p: {
  preventa?: boolean;
  agotado?: boolean;
  motivoNoComprable?: MotivoNoComprable | null;
  stockTotal?: number | null;
  fechaEstimada?: string | null;
}): EstadoTarjeta {
  // Los favoritos guardados antes de la fase 4 solo traen `agotado`.
  const motivo = p.motivoNoComprable ?? (p.agotado ? "agotado" : null);
  if (motivo) return { tipo: "no_comprable", motivo };
  if (p.preventa) return { tipo: "preventa", llega: p.fechaEstimada ? mesAnio(p.fechaEstimada) : null };
  if (p.stockTotal != null && p.stockTotal > 0 && p.stockTotal <= UMBRAL_STOCK_BAJO)
    return { tipo: "ultimas", piezas: p.stockTotal };
  return { tipo: "existencia" };
}

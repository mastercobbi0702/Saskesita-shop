/**
 * Textos del estado de una preventa. Módulo mínimo, sin `Intl` ni `@/lib/fechas`: el botón de la
 * ficha (cliente) solo necesita estas palabras y el trinquete no deja margen. `estado.ts` lo reexporta.
 */
import type { EstadoPanel } from "./estado";

export const TEXTO_ESTADO: Record<EstadoPanel, string> = {
  abierta: "Abierta",
  cupo_lleno: "Cupo lleno",
  cerrada: "Preventa cerrada",
  llegando: "Llegando",
  cancelada: "Cancelada por el proveedor",
  terminada: "Terminada",
};

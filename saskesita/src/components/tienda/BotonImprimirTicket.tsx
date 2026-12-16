"use client";

import Icono from "@/components/ui/Icono";

/**
 * Botón "Imprimir / Descargar ticket". Dispara el diálogo de impresión del
 * navegador (`window.print()`), que permite imprimir EN PAPEL o "Guardar como
 * PDF" — así un solo botón cubre imprimir y descargar, sin librerías de PDF.
 *
 * Qué se imprime lo controla el CSS de `@media print` (globals.css): se oculta
 * toda la app y solo se muestra `#ticket-imprimible` (ver `TicketCompra`).
 */
export function BotonImprimirTicket({ className = "" }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className={`inline-flex items-center gap-2 rounded-full border border-rosa-vivo px-5 py-2 text-[14px] font-medium text-rosa-vivo transition-colors hover:bg-rosa-suave ${className}`}
    >
      <Icono nombre="ticket" /> Imprimir / Descargar ticket
    </button>
  );
}

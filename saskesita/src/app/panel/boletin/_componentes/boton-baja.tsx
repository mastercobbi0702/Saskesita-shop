"use client";

import { darDeBajaSuscriptorAction } from "@/lib/datos/acciones-boletin-panel";
import { MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

/**
 * «Dar de baja» de una persona de la lista del boletín (B6 T4; E/P-07). Pide
 * confirmación con el diálogo del panel («Sí, dar de baja» / «No, volver») y,
 * al terminar, recarga la página (workaround del bug vercel/next.js#86055).
 * El texto va en #9a4a4a y no en `text-rojo`: AA también sobre el #fbedec del hover.
 */
export function BotonBaja({ id, correo }: { id: string; correo: string }) {
  const { pendiente, error, ejecutar } = useAccionPanel();

  return (
    <div>
      <button
        type="button"
        aria-label={`Dar de baja a ${correo}`}
        disabled={pendiente}
        onClick={() =>
          ejecutar(
            () => darDeBajaSuscriptorAction(id),
            {
              titulo: "Dar de baja del boletín",
              texto: `¿Dar de baja a ${correo}? Se borra de la lista.`,
              boton: "Sí, dar de baja",
            },
            `Diste de baja a ${correo}.`,
          )
        }
        className="min-h-11 rounded-full border border-rojo bg-white px-3 text-xs text-[#9a4a4a] transition-colors hover:bg-[#fbedec] disabled:opacity-60"
      >
        Dar de baja
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

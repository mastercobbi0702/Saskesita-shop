"use client";

import { useState } from "react";
import { reenviarEnlaceAction } from "@/lib/datos/acciones-enlaces-panel";
import { CLASES, MensajesAccion, useAccionPanel } from "./accion-panel";

/** «Reenviar enlace» del pedido (spec §8.1 y §8.4), con la opción de invalidar los anteriores. */
export function ReenviarEnlace({ pedidoId }: { pedidoId: string }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [revocar, setRevocar] = useState(false);
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-xs text-gris">
        <input type="checkbox" checked={revocar} onChange={(e) => setRevocar(e.target.checked)} />
        Invalidar los enlaces anteriores
      </label>
      <button
        type="button"
        disabled={pendiente}
        className={CLASES.secundario}
        onClick={() =>
          ejecutar(() => reenviarEnlaceAction(pedidoId, revocar), {
            texto: revocar
              ? "A la clienta le llega un correo con un enlace nuevo y los enlaces anteriores dejan de funcionar."
              : "A la clienta le llega un correo con un enlace nuevo; los anteriores siguen funcionando.",
            boton: "Sí, reenviar",
          })
        }
      >
        Reenviar enlace
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

"use client";

import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { resolverConversacionAction } from "@/lib/datos/acciones-chat-panel";

/**
 * «Marcar como resuelta» (diseño 5.4): corre la acción y recarga en duro (G23). Sale aunque la tienda esté
 * apagada. La conversación se reabre sola cuando la clienta vuelve a escribir.
 */
export function Resolver({ conversacionId }: { conversacionId: string }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  return (
    <div>
      <button
        type="button"
        className={CLASES.secundario}
        disabled={pendiente}
        onClick={() => ejecutar(() => resolverConversacionAction(conversacionId))}
      >
        Marcar como resuelta
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

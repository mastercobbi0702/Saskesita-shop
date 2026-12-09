"use client";

import { useId, useState } from "react";
import { marcarAvisoRebotadoAction } from "@/lib/datos/acciones-enlaces-panel";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";

/** «Marcar rebotado» (spec §8.4): el aviso salió pero no llegó; cuenta para la pena de A.3. */
export function BotonRebotado({ avisoId }: { avisoId: number }) {
  const id = useId();
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [abierto, setAbierto] = useState(false);
  const [nota, setNota] = useState("");

  if (!abierto) {
    return (
      <button type="button" className={`mt-1 ${CLASES.secundario}`} onClick={() => setAbierto(true)}>
        Marcar rebotado
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-2">
      <label htmlFor={id} className={CLASES.etiqueta}>
        Qué pasó con el correo
      </label>
      <input id={id} className={CLASES.campo} value={nota} onChange={(e) => setNota(e.target.value)} />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.peligro}
          onClick={() => {
            if (nota.trim().length < 5) {
              avisar("Escribe qué pasó (mínimo 5 letras).");
              return;
            }
            ejecutar(() => marcarAvisoRebotadoAction(avisoId, nota));
          }}
        >
          Confirmar rebote
        </button>
        <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setAbierto(false)}>
          Volver
        </button>
      </div>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

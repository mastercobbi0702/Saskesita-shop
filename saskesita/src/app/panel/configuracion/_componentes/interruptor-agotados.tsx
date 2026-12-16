"use client";

import { useState } from "react";
import { guardarConfigAction } from "@/lib/datos/acciones-config";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";

/**
 * «Mostrar agotados en la tienda» (Anexo A de panel-hoy; S6-4), encendido por
 * omisión. Lo aplican las listas del catálogo nuevo (fase 7b, M2); hasta
 * entonces solo se guarda.
 */
export function InterruptorAgotados({ inicial }: { inicial: boolean }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [mostrar, setMostrar] = useState(inicial);

  return (
    <section id="agotados" aria-labelledby="agotados-titulo" className="mb-6 rounded-md border border-linea bg-white p-6">
      <h2 id="agotados-titulo" className="font-serif text-lg text-tinta">
        Mostrar agotados en la tienda
      </h2>
      <p className="mb-4 mt-1 text-xs text-gris">
        Encendido: lo que no se puede comprar sale en las listas, marcado y al final. Apagado: las listas solo
        muestran lo que se puede comprar (la ficha de cada producto sigue abierta). Empieza a notarse con el
        catálogo nuevo.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => guardarConfigAction("mostrar_agotados", mostrar));
        }}
        className="space-y-3"
      >
        <label className="flex min-h-11 items-center gap-2 text-sm text-tinta">
          <input
            type="checkbox"
            role="switch"
            checked={mostrar}
            onChange={(e) => setMostrar(e.target.checked)}
            className="h-4 w-4 accent-rosa-vivo"
          />
          <span>Mostrar agotados</span>
        </label>
        <button type="submit" disabled={pendiente || mostrar === inicial} className={CLASES.primario}>
          Guardar interruptor
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </section>
  );
}

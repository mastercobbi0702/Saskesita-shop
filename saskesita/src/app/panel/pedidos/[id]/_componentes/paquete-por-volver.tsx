"use client";

import { useId, useState } from "react";
import { CLASES, MensajesAccion, useAccionPanel } from "@/app/panel/_componentes/accion-panel";
import { registrarRegresoPaqueteAction } from "@/lib/datos/acciones-envios";
import { mensajeDeError } from "@/lib/errores/codigos";

/**
 * «Paquete por volver» (B4 T2, D11): el pedido se canceló con el paquete en
 * camino y el inventario no se repuso. Quien recibe el paquete registra si
 * volvió («Ya volvió» devuelve las piezas al inventario) o no («No volvió»: el
 * inventario no cambia; si le llegó a la clienta, el cobro va por fuera y la
 * nota lo deja dicho). Va en el detalle del pedido y en Inventario.
 */
export function PaquetePorVolver({ pedidoId }: { pedidoId: string }) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [nota, setNota] = useState("");
  const id = useId();

  function registrar(volvio: boolean) {
    const limpia = nota.trim();
    if ([...limpia].length < 5) {
      avisar(mensajeDeError("NOTA_REGRESO_INVALIDA"));
      return;
    }
    ejecutar(
      () => registrarRegresoPaqueteAction({ pedidoId, volvio, nota: limpia }),
      volvio
        ? "Las piezas del paquete vuelven al inventario y se pueden vender otra vez. ¿Seguir?"
        : "El inventario no cambia y el paquete deja de estar pendiente. No se puede deshacer: si el " +
          "paquete regresa después, suma sus piezas a mano en Inventario con el motivo «Ajuste». ¿Seguir?",
    );
  }

  return (
    <div className="space-y-3">
      <label htmlFor={`${id}-nota-regreso`} className={CLASES.etiqueta}>
        Qué pasó con el paquete (por ejemplo, «Volvió por Estafeta, caja completa»)
      </label>
      <textarea
        id={`${id}-nota-regreso`}
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        rows={2}
        maxLength={300}
        className={CLASES.campo}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={pendiente} onClick={() => registrar(true)} className={CLASES.aprobar}>
          Ya volvió
        </button>
        <button type="button" disabled={pendiente} onClick={() => registrar(false)} className={CLASES.secundario}>
          No volvió
        </button>
      </div>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { abrirConversacionAction } from "@/lib/datos/acciones-chat-panel";
import { conFallo } from "@/lib/errores/codigos";
import { CLASES, MensajesAccion } from "./accion-panel";

/** `/panel/mensajes/<id>`, con `?pedido=<id del pedido>` si lo hay (diseño 5.5). */
export function destinoConversacion(id: string, pedidoId: string | null): string {
  return pedidoId ? `/panel/mensajes/${id}?pedido=${encodeURIComponent(pedidoId)}` : `/panel/mensajes/${id}`;
}

/**
 * «Escribirle a la clienta» (diseño 5.5), en el detalle del pedido y en la ficha. Abre la conversación (si no
 * existe la crea vacía; el primer mensaje lo escribe la persona) y lleva a ella con una navegación dura: la
 * acción no redirige (D17) y el panel no usa router.refresh (G23). Solo sale con la tienda encendida.
 */
export function EscribirleClienta({ clienteId, pedidoId }: { clienteId: string | null; pedidoId: string | null }) {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function abrir() {
    setError(null);
    iniciar(async () => {
      const r = await conFallo(abrirConversacionAction({ clienteId, pedidoId }));
      if (!r.ok) {
        setError(r.error);
        return;
      }
      window.location.assign(destinoConversacion(r.datos.id, pedidoId));
    });
  }

  return (
    <div>
      <button type="button" className={CLASES.secundario} disabled={pendiente} onClick={abrir}>
        Escribirle a la clienta
      </button>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

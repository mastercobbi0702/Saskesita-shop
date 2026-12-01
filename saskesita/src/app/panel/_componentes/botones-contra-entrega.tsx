"use client";

import { entregarContraEntregaAction, registrarPagoEfectivoAction } from "@/lib/datos/acciones-admin";
import type { EstadoPedido } from "@/types/database";
import { CLASES, MensajesAccion, useAccionPanel } from "./accion-panel";

/**
 * Cobro de una contra entrega (spec §8.1 y §3.6): «Pagado» cuando paga antes de
 * recibir; «Entregado y pagado» cuando entrega y cobra a la vez (también el
 * tardío de un cancelado por plazo y el de legado en logística).
 */
export function BotonesContraEntrega({ pedidoId, estado }: { pedidoId: string; estado: EstadoPedido }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  return (
    <div>
      <p className={CLASES.titulo}>Cobro contra entrega</p>
      <div className="flex flex-wrap gap-2">
        {estado === "pendiente_pago" ? (
          <button
            type="button"
            disabled={pendiente}
            className={CLASES.primario}
            onClick={() =>
              ejecutar(
                () => registrarPagoEfectivoAction(pedidoId),
                "¿Confirmas que recibiste el pago en efectivo? El pedido pasará a pagado y se descontará el inventario.",
              )
            }
          >
            ✓ Pagado
          </button>
        ) : null}
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.secundario}
          onClick={() =>
            ejecutar(
              () => entregarContraEntregaAction(pedidoId),
              "¿Le entregaste el pedido y te pagó? Queda entregado y pagado.",
            )
          }
        >
          Entregado y pagado
        </button>
      </div>
      <p className="mt-1.5 text-xs text-gris">
        «Pagado» si te paga antes de entregar; «Entregado y pagado» si entregas y cobras en el mismo momento.
      </p>
      <MensajesAccion pendiente={pendiente} error={error} />
    </div>
  );
}

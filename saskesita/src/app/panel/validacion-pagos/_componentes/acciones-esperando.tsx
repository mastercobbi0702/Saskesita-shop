"use client";

import Link from "next/link";
import { useState } from "react";
import { iniciarPlazoLiquidacionAction } from "@/lib/datos/acciones-preventa";
import { extenderPlazoAction } from "@/lib/datos/acciones-revision";
import type { FilaEsperando } from "@/lib/datos/comprobantes-admin";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { BotonesContraEntrega } from "../../_componentes/botones-contra-entrega";
import { ReenviarEnlace } from "../../_componentes/reenviar-enlace";
import { AdjuntarComprobante } from "./adjuntar-comprobante";

/**
 * Acciones de un pago en «Esperando pago» (spec §8.1): según el método, Mercado
 * Pago (lo confirma el webhook), la contra entrega («Pagado», «Entregado y
 * pagado», extender, reenviar y cancelar) o la transferencia («Ya le avisé»,
 * extender, adjuntar, «Lo vi en mi banco», reenviar y cancelar).
 */
export function AccionesEsperando({ fila }: { fila: FilaEsperando }) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [extender, setExtender] = useState(false);
  const [horas, setHoras] = useState("24");
  const [motivo, setMotivo] = useState("");
  const cancelar = (
    <Link href={`/panel/pedidos/${fila.pedido_id}#cancelar`} className="inline-block text-xs text-rojo hover:underline">
      Cancelar el pedido…
    </Link>
  );

  const contraEntrega = fila.tipo === "contra_entrega";
  if (fila.tipo === "mercadopago") {
    return (
      <div className="mt-4 space-y-2 border-t border-linea pt-4 text-xs text-gris">
        <p>Lo confirma Mercado Pago cuando la clienta paga. Si no paga en 24 h, se cancela solo.</p>
        {cancelar}
      </div>
    );
  }

  function confirmarExtension() {
    const h = Number(horas);
    if (!Number.isInteger(h) || h < 1 || h > 168) return avisar("Elige entre 1 y 168 horas.");
    if (motivo.trim().length < 5) return avisar("Escribe el motivo (5 caracteres o más).");
    ejecutar(() => extenderPlazoAction({ pagoId: fila.pago_id, pedidoId: fila.pedido_id, horas: h, motivo }), {
      titulo: "¿Ampliar el plazo?",
      texto: `Se amplía ${h} h el plazo de este pago y a la clienta le llega un correo con su nuevo plazo.`,
      boton: "Sí, ampliar",
    });
  }

  return (
    <div className="mt-4 space-y-4 border-t border-linea pt-4">
      {/* Contra entrega: cobra o, si no se entregó a tiempo, extiende (§10 caso 23). */}
      {contraEntrega ? <BotonesContraEntrega pedidoId={fila.pedido_id} estado={fila.pedido_estado} /> : null}
      {fila.esperando_aviso ? (
        <button
          type="button"
          disabled={pendiente}
          className={CLASES.primario}
          onClick={() =>
            ejecutar(
              () => iniciarPlazoLiquidacionAction(fila.pago_id, fila.pedido_id),
              "¿Ya le avisaste por WhatsApp que llegó su preventa? Arranca su plazo de 7 días para liquidar y se le manda el correo.",
            )
          }
        >
          Ya le avisé
        </button>
      ) : extender ? (
        <div className="space-y-2">
          <label className="block">
            <span className={CLASES.etiqueta}>Horas (1 a 168)</span>
            <input
              type="number"
              min={1}
              max={168}
              value={horas}
              onChange={(e) => setHoras(e.target.value)}
              className={CLASES.campo}
            />
          </label>
          <p className="text-xs text-gris">
            En total, un pago admite hasta 168 h (7 días) de ampliación, y no se amplía mientras tenga un comprobante en revisión.
          </p>
          <label className="block">
            <span className={CLASES.etiqueta}>Motivo del plazo</span>
            <input value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} className={CLASES.campo} />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pendiente} className={CLASES.primario} onClick={confirmarExtension}>
              Confirmar extensión
            </button>
            <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setExtender(false)}>
              Volver
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={CLASES.secundario} onClick={() => setExtender(true)}>
          Extender plazo
        </button>
      )}
      <MensajesAccion pendiente={pendiente} error={error} />
      {/* adjuntar_comprobante_panel solo acepta transferencias. */}
      {contraEntrega ? null : <AdjuntarComprobante pagoId={fila.pago_id} pedidoId={fila.pedido_id} />}
      <ReenviarEnlace pedidoId={fila.pedido_id} />
      {cancelar}
    </div>
  );
}

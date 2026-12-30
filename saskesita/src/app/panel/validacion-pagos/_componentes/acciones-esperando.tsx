"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { notaDeMensaje } from "@/lib/chat/reglas";
import type { MensajeConstancia } from "@/lib/chat/tipos";
import { mensajesParaConstanciaAction } from "@/lib/datos/acciones-chat-panel";
import { iniciarPlazoLiquidacionAction } from "@/lib/datos/acciones-preventa";
import { conFallo } from "@/lib/errores/codigos";
import { fechaHoraPanel, inicialSinIntentos } from "@/lib/comprobantes/revision";
import { extenderPlazoAction, registrarClientaEscribioAction } from "@/lib/datos/acciones-revision";
import type { FilaEsperando } from "@/lib/datos/comprobantes-admin";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { aLocal, useAhoraLocal } from "../../_componentes/ahora-local";
import { BotonesContraEntrega } from "../../_componentes/botones-contra-entrega";
import { ElegirMensaje } from "../../_componentes/elegir-mensaje";
import { ReenviarEnlace } from "../../_componentes/reenviar-enlace";
import { AdjuntarComprobante } from "./adjuntar-comprobante";

/**
 * Acciones de un pago en «Esperando pago» (spec §8.1): según el método, Mercado
 * Pago (lo confirma el webhook), la contra entrega («Pagado», «Entregado y
 * pagado», extender, reenviar y cancelar) o la transferencia («Ya le avisé»,
 * extender, adjuntar, «Lo vi en mi banco», reenviar y cancelar). Sin intentos
 * no se extiende (D6): el pago inicial lleva «Me escribió a tiempo» (B3 T12, D3).
 */
export function AccionesEsperando({ fila }: { fila: FilaEsperando }) {
  const { pendiente, error, ejecutar, avisar } = useAccionPanel();
  const [extender, setExtender] = useState(false);
  const [horas, setHoras] = useState("24");
  const [motivo, setMotivo] = useState("");
  const [marcar, setMarcar] = useState(false);
  const [escribioEn, setEscribioEn] = useState("");
  const [nota, setNota] = useState("");
  // P6 (diseño 17.4): «Elegir su mensaje» carga los mensajes del pedido a pedido; null = todavía no.
  const [mensajes, setMensajes] = useState<MensajeConstancia[] | null>(null);
  const [elegido, setElegido] = useState<MensajeConstancia | null>(null);
  const [buscando, iniciar] = useTransition();
  const ahora = useAhoraLocal();
  // La hora del mensaje no pasa de ahora ni del fin del plazo (AAAA-MM-DDTHH:mm se compara como texto).
  const venceLocal = fila.vence_en ? aLocal(fila.vence_en) : undefined;
  const maxEscribio = ahora && venceLocal && venceLocal < ahora ? venceLocal : ahora;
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

  function buscarMensajes() {
    iniciar(async () => {
      const r = await conFallo(mensajesParaConstanciaAction(fila.pedido_id));
      if (!r.ok) {
        avisar(r.error);
        return;
      }
      avisar(null);
      setMensajes(r.datos.mensajes);
    });
  }

  function elegir(m: MensajeConstancia) {
    setElegido(m);
    setNota(notaDeMensaje(m.id, m.texto));
  }

  function guardarMarca() {
    if (!elegido && !escribioEn) return avisar("Escribe la fecha y la hora de su mensaje.");
    if (nota.trim().length < 5) return avisar("Escribe una nota (5 caracteres o más).");
    ejecutar(
      () =>
        registrarClientaEscribioAction({
          pagoId: fila.pago_id,
          // P6: con un mensaje elegido, su hora (la base revisa que sea antes del fin del plazo).
          escribioEn: elegido ? elegido.creado_en : new Date(escribioEn).toISOString(),
          nota,
        }),
      {
        titulo: "¿Marcar que te escribió a tiempo?",
        texto:
          "El pedido ya no se cancela solo: lo resuelves al adjuntar su comprobante o al cancelarlo. " +
          "La marca no se quita y a la clienta no le llega correo.",
        boton: "Sí, marcar",
      },
    );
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
      ) : fila.sin_subida ? (
        // Sin intentos no se extiende el plazo (D6); la marca solo va en el pago inicial y una vez (D3).
        !inicialSinIntentos(fila) || fila.clienta_escribio_en ? null : marcar ? (
          <div className="space-y-2">
            {mensajes === null ? (
              <button type="button" disabled={pendiente || buscando} className={CLASES.secundario} onClick={buscarMensajes}>
                Elegir su mensaje
              </button>
            ) : (
              <ElegirMensaje
                nombre={`escribio-${fila.pago_id}`}
                mensajes={mensajes}
                elegido={elegido?.id ?? null}
                onElegir={elegir}
              />
            )}
            {elegido ? null : (
              <label className="block">
                <span className={CLASES.etiqueta}>Fecha y hora de su mensaje</span>
                <input
                  type="datetime-local"
                  max={maxEscribio}
                  value={escribioEn}
                  onChange={(e) => setEscribioEn(e.target.value)}
                  className={CLASES.campo}
                />
              </label>
            )}
            {fila.vence_en ? (
              <p className="text-xs text-gris">
                Cuenta si te escribió antes del {fechaHoraPanel(fila.vence_en)}, el fin de su plazo.
              </p>
            ) : null}
            <label className="block">
              <span className={CLASES.etiqueta}>Nota (qué te escribió y por dónde)</span>
              <textarea
                value={nota}
                maxLength={500}
                rows={2}
                onChange={(e) => setNota(e.target.value)}
                className={CLASES.campo}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pendiente} className={CLASES.primario} onClick={guardarMarca}>
                Guardar la marca
              </button>
              <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setMarcar(false)}>
                Volver
              </button>
            </div>
          </div>
        ) : (
          <button type="button" disabled={pendiente} className={CLASES.secundario} onClick={() => setMarcar(true)}>
            Me escribió a tiempo
          </button>
        )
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

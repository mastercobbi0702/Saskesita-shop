"use client";

import { useState } from "react";
import { PUNTOS_ENTREGA_ACAPULCO } from "@/lib/constantes";
import {
  marcarDevolucionEnviadaAction,
  marcarDevolucionRecibidaAction,
  rechazarDevolucionAction,
} from "@/lib/datos/acciones-devoluciones";
import { MOTIVOS_RECHAZO_DEVOLUCION } from "@/lib/reembolsos/presentacion";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import { useAhoraLocal } from "../../_componentes/ahora-local";

type Ids = { devolucionId: string; pedidoId: string };
type MotivoRechazo = (typeof MOTIVOS_RECHAZO_DEVOLUCION)[number]["valor"];

const RESUMEN = `${CLASES.secundario} inline-block cursor-pointer list-none`;

export function MarcarEnviada({ devolucionId, pedidoId }: Ids) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const ahora = useAhoraLocal();
  const [guia, setGuia] = useState("");
  const [enviadoEn, setEnviadoEn] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Registrar que la mandó</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() =>
            marcarDevolucionEnviadaAction({
              devolucionId,
              pedidoId,
              guia,
              enviadoEn: new Date(enviadoEn).toISOString(),
            }),
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>Guía de regreso (opcional)</span>
          <input
            value={guia}
            onChange={(e) => setGuia(e.target.value)}
            maxLength={120}
            className={`${CLASES.campo} font-mono`}
          />
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Fecha y hora en que la entregó a la paquetería</span>
          <input
            type="datetime-local"
            value={enviadoEn}
            max={ahora}
            onChange={(e) => setEnviadoEn(e.target.value)}
            required
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar envío
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

/** `cancela`: «Marcar recibida» cancela el pedido (la regla de marcar_devolucion_recibida, calculada en el servidor). */
export function MarcarRecibida({
  devolucionId,
  pedidoId,
  esRevocacion,
  cancela,
}: Ids & { esRevocacion: boolean; cancela: boolean }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [punto, setPunto] = useState("");
  const [nota, setNota] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Devolución recibida</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => marcarDevolucionRecibidaAction({ devolucionId, pedidoId, nota, puntoEntrega: punto || null }),
            !esRevocacion
              ? undefined
              : cancela
                ? "Las piezas regresan al inventario, se cancela el pedido y nace el reembolso de lo pagado, menos lo que no se devuelve (el envío extra ya usado y, si las reglas legales lo piden, el envío). ¿Seguir?"
                : "Esas piezas regresan al inventario y nace el reembolso por el valor de esas piezas, sin envío. ¿Seguir?",
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>¿Cómo llegó?</span>
          <select value={punto} onChange={(e) => setPunto(e.target.value)} className={CLASES.campo}>
            <option value="">Por paquetería</option>
            {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
              <option key={p} value={p}>
                En persona en {p}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota de la recepción</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            required
            minLength={5}
            maxLength={500}
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.aprobar}>
          Marcar recibida
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

export function RechazarDevolucion({ devolucionId, pedidoId }: Ids) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [motivo, setMotivo] = useState<MotivoRechazo>(MOTIVOS_RECHAZO_DEVOLUCION[0].valor);
  const [nota, setNota] = useState("");
  return (
    <details>
      <summary className={RESUMEN}>Rechazar</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => rechazarDevolucionAction({ devolucionId, pedidoId, motivo, nota }),
            "La pieza se le regresa a la clienta a su costo. ¿Rechazar la devolución?",
          );
        }}
        className="mt-3 space-y-3"
      >
        <label className="block">
          <span className={CLASES.etiqueta}>Motivo del rechazo</span>
          <select value={motivo} onChange={(e) => setMotivo(e.target.value as MotivoRechazo)} className={CLASES.campo}>
            {MOTIVOS_RECHAZO_DEVOLUCION.map((m) => (
              <option key={m.valor} value={m.valor}>
                {m.etiqueta}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={CLASES.etiqueta}>Nota del rechazo</span>
          <textarea
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={2}
            required
            minLength={5}
            maxLength={500}
            className={CLASES.campo}
          />
        </label>
        <button type="submit" disabled={pendiente} className={CLASES.peligro}>
          Rechazar devolución
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </details>
  );
}

"use client";

import { formatearInstante } from "@/lib/fechas";
import { useState, useTransition } from "react";
import { cambiarEstadoPedidoAction, guardarEnvioAction } from "@/lib/datos/acciones-envios";
import { marcarPreventaListaAction } from "@/lib/datos/acciones-preventa";
import { cancelarPedidoAction } from "@/lib/datos/acciones-cancelacion";
import { ESTADOS_CON_FORMULARIO, estadosSiguientes, notaGuiaExistencia, PAQUETERIAS } from "@/lib/envios";
import { BotonesContraEntrega } from "@/app/panel/_componentes/botones-contra-entrega";
import { etiquetaEstado } from "@/app/panel/_componentes/etiquetas";
import type { EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Panel de acciones compartido para el detalle de pedido y la bandeja de
 * envíos: cambia el estado dentro de la matriz de logística (spec §1.1), captura
 * paquetería + guía y, en contra entrega, cobra.
 *
 * Tras cada acción exitosa recarga la vista (recarga dura: workaround del bug
 * vercel/next.js#86055; ver accion-panel.tsx).
 */

const ETIQUETA_PAQUETERIA: Record<Paqueteria, { texto: string; icono: string }> = {
  estafeta: { texto: "Estafeta", icono: "🚚" },
  fedex: { texto: "FedEx", icono: "✈️" },
  correos: { texto: "Correos de México", icono: "📮" },
};

export function PanelAccionesPedido({
  pedidoId,
  estadoActual,
  metodoPago,
  paqueteriaActual,
  guiaActual,
  guiaExistencia = null,
  compacto = false,
  tienePreventaPorLiquidar = false,
  preventaListaEn = null,
  pedidoCancelable = false,
  cobroContraEntregaPendiente = false,
}: {
  pedidoId: string;
  estadoActual: EstadoPedido;
  metodoPago: MetodoPago | null;
  paqueteriaActual: Paqueteria | null;
  guiaActual: string | null;
  /** Guía de lo de existencia si salió por separado (T14, mixto, T21). */
  guiaExistencia?: string | null;
  compacto?: boolean;
  /** Hay renglones de preventa con saldo pendiente (solo detalle). */
  tienePreventaPorLiquidar?: boolean;
  /** Fecha ISO en que ya se marcó la preventa lista, o null si aún no. */
  preventaListaEn?: string | null;
  /** El pedido admite cancelación (no está entregado ni cancelado). */
  pedidoCancelable?: boolean;
  /** Contra entrega con el cobro pendiente: «Pagado» / «Entregado y pagado». */
  cobroContraEntregaPendiente?: boolean;
}) {
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [paqueteria, setPaqueteria] = useState<Paqueteria | null>(paqueteriaActual);
  const [guia, setGuia] = useState(guiaActual ?? "");

  const [mostrarCancelar, setMostrarCancelar] = useState(false);
  const [motivoCancelacion, setMotivoCancelacion] = useState("");

  // «→ Enviado» no es un botón suelto: exige el formulario de guía (spec §8.5).
  const siguientes = estadosSiguientes(estadoActual, metodoPago).filter(
    (e) => !ESTADOS_CON_FORMULARIO.includes(e),
  );
  const finalizado = estadoActual === "entregado" || estadoActual === "cancelado";
  const muestraGestion = !compacto;
  const soloGuia = estadoActual === "enviado" || estadoActual === "en_reparto";
  const puedeRegistrarEnvio = soloGuia || estadoActual === "pagado" || estadoActual === "en_preparacion";

  const notaExistencia = notaGuiaExistencia(estadoActual, guiaActual, guiaExistencia);

  function cambiarEstado(nuevoEstado: EstadoPedido) {
    setError(null);
    setOk(null);
    startTransition(async () => {
      const res = await cambiarEstadoPedidoAction(pedidoId, nuevoEstado);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk(`Estado actualizado a "${etiquetaEstado(nuevoEstado)}".`);
      window.location.reload();
    });
  }

  function guardarEnvio() {
    setError(null);
    setOk(null);
    if (!paqueteria) {
      setError("Elige una paquetería.");
      return;
    }
    if (!guia.trim()) {
      setError("Captura el número de guía.");
      return;
    }
    startTransition(async () => {
      const res = await guardarEnvioAction(pedidoId, paqueteria, guia);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk(soloGuia ? "Guía actualizada." : "Envío registrado. Pedido marcado como enviado.");
      window.location.reload();
    });
  }

  function marcarPreventaLista() {
    setError(null);
    setOk(null);
    if (
      !window.confirm(
        "¿Marcar esta preventa como lista para liquidar? Se avisará al cliente por correo para que pague el saldo.",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const res = await marcarPreventaListaAction(pedidoId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk("Preventa marcada como lista. Se avisó al cliente.");
      window.location.reload();
    });
  }

  function cancelar() {
    setError(null);
    setOk(null);
    const motivo = motivoCancelacion.trim();
    if (!motivo) {
      setError("Escribe el motivo de la cancelación.");
      return;
    }
    if (
      !window.confirm(
        "¿Cancelar este pedido? Esto repondrá el stock descontado y marcará el pedido como cancelado.",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const res = await cancelarPedidoAction({ pedidoId, motivo, destino: "ofrecer_eleccion", constancia: null });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk("Pedido cancelado y stock repuesto.");
      setMostrarCancelar(false);
      setMotivoCancelacion("");
      window.location.reload();
    });
  }

  const tituloClases = "mb-2 text-xs uppercase tracking-wider text-gris";

  return (
    <div className="space-y-5">
      {cobroContraEntregaPendiente ? (
        <div className={compacto ? "" : "border-b border-linea pb-5"}>
          <BotonesContraEntrega pedidoId={pedidoId} estado={estadoActual} />
        </div>
      ) : null}

      {!compacto ? <p className={tituloClases}>Cambiar estado</p> : null}
      {finalizado ? (
        <p className="rounded-[10px] border border-dashed border-linea bg-crema p-3 text-xs text-gris">
          Este pedido está {etiquetaEstado(estadoActual).toLowerCase()}; no admite más cambios de estado.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {siguientes.length === 0 ? (
            <p className="text-xs text-gris">No hay avances de estado disponibles ahora mismo.</p>
          ) : (
            siguientes.map((est) => (
              <button
                key={est}
                type="button"
                disabled={pendiente}
                onClick={() => cambiarEstado(est)}
                className="rounded-full border border-dorado bg-white px-4 py-1.5 text-xs text-dorado-osc transition-colors hover:bg-[#fdf6ea] disabled:opacity-60"
              >
                → {etiquetaEstado(est)}
              </button>
            ))
          )}
        </div>
      )}

      {puedeRegistrarEnvio ? (
        <div className={compacto ? "" : "border-t border-linea pt-5"}>
          <p className={tituloClases}>Paquetería y guía</p>
          <div className="mb-3 flex flex-wrap gap-2">
            {PAQUETERIAS.map((pq) => {
              const activo = paqueteria === pq;
              const info = ETIQUETA_PAQUETERIA[pq];
              return (
                <button
                  key={pq}
                  type="button"
                  disabled={pendiente}
                  onClick={() => setPaqueteria(pq)}
                  className={`flex-1 rounded-[10px] border px-3 py-2 text-center text-xs transition-colors disabled:opacity-60 ${
                    activo
                      ? "border-dorado bg-[#fdf6ea] text-dorado-osc"
                      : "border-linea bg-white text-gris hover:border-dorado"
                  }`}
                >
                  <span className="mr-1">{info.icono}</span>
                  {info.texto}
                </button>
              );
            })}
          </div>

          <input
            type="text"
            value={guia}
            onChange={(e) => setGuia(e.target.value)}
            disabled={pendiente}
            placeholder="Número de guía de la paquetería…"
            className="w-full rounded-[10px] border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none placeholder:text-gris/70 focus:border-dorado disabled:opacity-60"
          />
          {notaExistencia ? (
            <p className="mt-1.5 rounded-[10px] border border-dashed border-linea bg-crema p-2 text-xs text-gris">
              {notaExistencia}
            </p>
          ) : null}
          <p className="mt-1.5 text-xs text-gris">
            {soloGuia
              ? "Solo se actualiza la guía; el estado no cambia."
              : `Se guardará y el pedido pasará a ${etiquetaEstado("enviado").toLowerCase()}.`}
          </p>

          <button
            type="button"
            disabled={pendiente}
            onClick={guardarEnvio}
            className="mt-3 w-full rounded-full border border-rosa-vivo bg-rosa-vivo px-4 py-2.5 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60"
          >
            {soloGuia ? "Actualizar guía" : "✓ Marcar como enviado"}
          </button>
        </div>
      ) : null}

      {muestraGestion && tienePreventaPorLiquidar ? (
        <div className="border-t border-linea pt-5">
          <p className={tituloClases}>Preventa</p>
          {preventaListaEn ? (
            <p className="rounded-[10px] border border-rosa-palo bg-rosa-suave/60 p-3 text-xs text-rosa-vivo">
              🌸 Preventa lista desde{" "}
              {formatearInstante(preventaListaEn, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}. El
              cliente ya puede liquidar el saldo.
            </p>
          ) : (
            <>
              <button
                type="button"
                disabled={pendiente}
                onClick={marcarPreventaLista}
                className="w-full rounded-full border border-rosa-vivo bg-rosa-vivo px-4 py-2.5 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60"
              >
                🌸 Marcar preventa lista para liquidar
              </button>
              <p className="mt-1.5 text-xs text-gris">Se avisará al cliente por correo para que pague el saldo.</p>
            </>
          )}
        </div>
      ) : null}

      {muestraGestion && pedidoCancelable ? (
        <div className="border-t border-linea pt-5">
          <p className={tituloClases}>Cancelar pedido</p>
          {mostrarCancelar ? (
            <div className="space-y-2">
              <textarea
                value={motivoCancelacion}
                onChange={(e) => setMotivoCancelacion(e.target.value)}
                disabled={pendiente}
                rows={2}
                placeholder="Motivo de la cancelación…"
                className="w-full rounded-[10px] border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none placeholder:text-gris/70 focus:border-rojo disabled:opacity-60"
              />
              <p className="text-xs text-gris">
                Esto repondrá el stock descontado y marcará el pedido como cancelado.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={cancelar}
                  className="flex-1 rounded-full border border-rojo bg-white px-4 py-2 text-xs text-rojo transition-colors hover:bg-[#fbedec] disabled:opacity-60"
                >
                  ✕ Confirmar cancelación
                </button>
                <button
                  type="button"
                  disabled={pendiente}
                  onClick={() => {
                    setMostrarCancelar(false);
                    setMotivoCancelacion("");
                    setError(null);
                  }}
                  className="rounded-full border border-linea bg-white px-4 py-2 text-xs text-gris transition-colors hover:bg-crema disabled:opacity-60"
                >
                  Volver
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={pendiente}
              onClick={() => setMostrarCancelar(true)}
              className="w-full rounded-full border border-rojo bg-white px-4 py-2 text-sm text-rojo transition-colors hover:bg-[#fbedec] disabled:opacity-60"
            >
              ✕ Cancelar pedido
            </button>
          )}
        </div>
      ) : null}

      {pendiente ? (
        <p role="status" className="text-xs text-gris">
          Procesando…
        </p>
      ) : null}
      {ok ? (
        <p role="status" className="text-xs text-verde">
          {ok}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs text-rojo">
          {error}
        </p>
      ) : null}
    </div>
  );
}

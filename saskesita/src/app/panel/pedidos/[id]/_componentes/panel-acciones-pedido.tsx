"use client";

import { useState, useTransition } from "react";
import { cambiarEstadoPedidoAction, guardarEnvioAction } from "@/lib/datos/acciones-envios";
import { ESTADOS_CON_FORMULARIO, estadosSiguientes, notaGuiaExistencia, PAQUETERIAS } from "@/lib/envios";
import { BotonesContraEntrega } from "@/app/panel/_componentes/botones-contra-entrega";
import { etiquetaEstado } from "@/app/panel/_componentes/etiquetas";
import type { EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Panel de acciones compartido para el detalle de pedido y la bandeja de
 * envíos: cambia el estado dentro de la matriz de logística (spec §1.1), captura
 * paquetería + guía y, en contra entrega, cobra. La preventa y la cancelación
 * viven en el detalle (`preventa-pedido.tsx` y `cancelar-pedido.tsx`).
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
  /** Contra entrega con el cobro pendiente: «Pagado» / «Entregado y pagado». */
  cobroContraEntregaPendiente?: boolean;
}) {
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [paqueteria, setPaqueteria] = useState<Paqueteria | null>(paqueteriaActual);
  const [guia, setGuia] = useState(guiaActual ?? "");

  // «→ Enviado» no es un botón suelto: exige el formulario de guía (spec §8.5).
  const siguientes = estadosSiguientes(estadoActual, metodoPago).filter(
    (e) => !ESTADOS_CON_FORMULARIO.includes(e),
  );
  const finalizado = estadoActual === "entregado" || estadoActual === "cancelado";
  const soloGuia = estadoActual === "enviado" || estadoActual === "en_reparto";
  const puedeRegistrarEnvio = soloGuia || estadoActual === "pagado" || estadoActual === "en_preparacion";

  const notaExistencia = notaGuiaExistencia(estadoActual, guiaActual, guiaExistencia);

  function cambiarEstado(nuevoEstado: EstadoPedido) {
    setError(null);
    setOk(null);
    startTransition(async () => {
      const res = await cambiarEstadoPedidoAction(pedidoId, nuevoEstado, estadoActual);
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
      const res = await guardarEnvioAction(pedidoId, paqueteria, guia, estadoActual);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk(soloGuia ? "Guía actualizada." : "Envío registrado. Pedido marcado como enviado.");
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
            className="w-full rounded-[10px] border border-linea bg-white px-3 py-2.5 text-sm text-tinta outline-none placeholder:text-gris focus:border-dorado disabled:opacity-60"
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

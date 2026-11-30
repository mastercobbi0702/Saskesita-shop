"use client";

import { formatearInstante } from "@/lib/fechas";
import { useState, useTransition } from "react";
import {
  cambiarEstadoPedidoAction,
  guardarEnvioAction,
} from "@/lib/datos/acciones-envios";
import { marcarPreventaListaAction } from "@/lib/datos/acciones-preventa";
import { cancelarPedidoAction } from "@/lib/datos/acciones-cancelacion";
import { registrarPagoEfectivoAction } from "@/lib/datos/acciones-admin";
import { estadosSiguientes, PAQUETERIAS } from "@/lib/envios";
import { etiquetaEstado } from "@/app/panel/_componentes/etiquetas";
import type { EstadoPedido, Paqueteria } from "@/types/database";

/**
 * Panel de acciones compartido para el detalle de pedido y la bandeja de
 * envíos: cambia el estado del pedido (según transiciones permitidas) y captura
 * paquetería + número de guía para marcarlo como enviado.
 *
 * En el detalle del pedido (no en modo `compacto`) ofrece además dos acciones
 * de gestión, según props opcionales:
 *   - Marcar la preventa lista para liquidar (si hay saldo pendiente y aún no
 *     se ha marcado) → `marcarPreventaListaAction`.
 *   - Cancelar el pedido reponiendo stock (si no está entregado ni cancelado),
 *     pidiendo un motivo → `cancelarPedidoAction`.
 *   - Registrar el cobro en efectivo de un pedido contra entrega ("Pagado")
 *     → `registrarPagoEfectivoAction`: el pedido pasa a pagado, la reserva se
 *     vuelve venta y desde ahí sigue su flujo normal.
 *
 * Tras cada acción exitosa recarga la vista (recarga dura: workaround del
 * bug vercel/next.js#86055; ver el comentario en botones-validacion.tsx).
 *
 * Modo `compacto`: variante reducida para listas (oculta títulos de sección y
 * las acciones de preventa/cancelación, que solo viven en el detalle).
 */

const ETIQUETA_PAQUETERIA: Record<
  Paqueteria,
  { texto: string; icono: string }
> = {
  estafeta: { texto: "Estafeta", icono: "🚚" },
  fedex: { texto: "FedEx", icono: "✈️" },
  correos: { texto: "Correos de México", icono: "📮" },
};

export function PanelAccionesPedido({
  pedidoId,
  estadoActual,
  paqueteriaActual,
  guiaActual,
  compacto = false,
  tienePreventaPorLiquidar = false,
  preventaListaEn = null,
  pedidoCancelable = false,
  cobroEfectivoPendiente = false,
}: {
  pedidoId: string;
  estadoActual: EstadoPedido;
  paqueteriaActual: Paqueteria | null;
  guiaActual: string | null;
  compacto?: boolean;
  /** Hay renglones de preventa con saldo pendiente (solo detalle). */
  tienePreventaPorLiquidar?: boolean;
  /** Fecha ISO en que ya se marcó la preventa lista, o null si aún no. */
  preventaListaEn?: string | null;
  /** El pedido admite cancelación (no está entregado ni cancelado). */
  pedidoCancelable?: boolean;
  /** Contra entrega de contado aún sin cobrar (solo detalle). */
  cobroEfectivoPendiente?: boolean;
}) {
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [paqueteria, setPaqueteria] = useState<Paqueteria | null>(
    paqueteriaActual,
  );
  const [guia, setGuia] = useState(guiaActual ?? "");

  // Estado del formulario de cancelación: se despliega al pulsar "Cancelar".
  const [mostrarCancelar, setMostrarCancelar] = useState(false);
  const [motivoCancelacion, setMotivoCancelacion] = useState("");

  // Excluimos `cancelado` de las transiciones rápidas: la cancelación se hace
  // ahora con la acción dedicada (`cancelarPedidoAction`), que REPONE el stock.
  // El cambio de estado directo solo actualizaba el estado y dejaba el stock
  // descontado, así que evitamos esa vía aquí para no duplicar el botón con dos
  // comportamientos distintos.
  const siguientes = estadosSiguientes(estadoActual).filter(
    (e) => e !== "cancelado",
  );
  const finalizado =
    estadoActual === "entregado" || estadoActual === "cancelado";

  // Estas acciones de gestión solo se muestran en el detalle (no en listas).
  const muestraGestion = !compacto;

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
      // Recarga DURA: workaround del bug vercel/next.js#86055 (ver botones-validacion).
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
      setOk("Envío registrado. Pedido marcado como enviado.");
      // Recarga DURA: workaround del bug vercel/next.js#86055 (ver botones-validacion).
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
      // Recarga DURA: workaround del bug vercel/next.js#86055 (ver botones-validacion).
      window.location.reload();
    });
  }

  function registrarPagoEfectivo() {
    setError(null);
    setOk(null);
    if (
      !window.confirm(
        "¿Confirmas que recibiste el pago en efectivo? El pedido pasará a pagado y se descontará el inventario.",
      )
    ) {
      return;
    }
    startTransition(async () => {
      const res = await registrarPagoEfectivoAction(pedidoId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk("Pago en efectivo registrado. El pedido pasó a pagado.");
      // Recarga DURA: workaround del bug vercel/next.js#86055 (ver botones-validacion).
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
      const res = await cancelarPedidoAction(pedidoId, motivo);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setOk("Pedido cancelado y stock repuesto.");
      setMostrarCancelar(false);
      setMotivoCancelacion("");
      // Recarga DURA: workaround del bug vercel/next.js#86055 (ver botones-validacion).
      window.location.reload();
    });
  }

  const tituloClases = "mb-2 text-xs uppercase tracking-wider text-gris";
  // Permite capturar/actualizar guía mientras el pedido siga en flujo de envío.
  const puedeRegistrarEnvio =
    estadoActual === "pagado" ||
    estadoActual === "en_preparacion" ||
    estadoActual === "enviado" ||
    estadoActual === "en_reparto";

  return (
    <div className="space-y-5">
      {/* Cobro en efectivo (contra entrega): es LA acción pendiente de este
          pedido, así que va primero. */}
      {muestraGestion && cobroEfectivoPendiente ? (
        <div className="border-b border-linea pb-5">
          <p className={tituloClases}>Cobro en efectivo</p>
          <button
            type="button"
            disabled={pendiente}
            onClick={registrarPagoEfectivo}
            className="w-full rounded-full border border-rosa-vivo bg-rosa-vivo px-4 py-2.5 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60"
          >
            ✓ Pagado
          </button>
          <p className="mt-1.5 text-xs text-gris">
            Presiónalo cuando la clienta te pague en efectivo. El pedido pasa a
            pagado y sigue su flujo normal.
          </p>
        </div>
      ) : null}

      {/* Cambio de estado */}
      {!compacto ? <p className={tituloClases}>Cambiar estado</p> : null}
      {finalizado ? (
        <p className="rounded-[10px] border border-dashed border-linea bg-crema p-3 text-xs text-gris">
          Este pedido está {etiquetaEstado(estadoActual).toLowerCase()}; no
          admite más cambios de estado.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {siguientes.length === 0 ? (
            <p className="text-xs text-gris">
              No hay avances de estado disponibles ahora mismo.
            </p>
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

      {/* Captura de paquetería + guía */}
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
          <p className="mt-1.5 text-xs text-gris">
            Se guardará y el pedido pasará a{" "}
            {etiquetaEstado("enviado").toLowerCase()}.
          </p>

          <button
            type="button"
            disabled={pendiente}
            onClick={guardarEnvio}
            className="mt-3 w-full rounded-full border border-rosa-vivo bg-rosa-vivo px-4 py-2.5 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60"
          >
            {estadoActual === "enviado" || estadoActual === "en_reparto"
              ? "Actualizar guía"
              : "✓ Marcar como enviado"}
          </button>
        </div>
      ) : null}

      {/* Gestión de preventa: marcar lista para liquidar o avisar que ya lo está. */}
      {muestraGestion && tienePreventaPorLiquidar ? (
        <div className="border-t border-linea pt-5">
          <p className={tituloClases}>Preventa</p>
          {preventaListaEn ? (
            <p className="rounded-[10px] border border-rosa-palo bg-rosa-suave/60 p-3 text-xs text-rosa-vivo">
              🌸 Preventa lista desde {formatearFechaCorta(preventaListaEn)}. El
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
              <p className="mt-1.5 text-xs text-gris">
                Se avisará al cliente por correo para que pague el saldo.
              </p>
            </>
          )}
        </div>
      ) : null}

      {/* Cancelación con reposición de stock: acción de advertencia, no primaria. */}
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
                Esto repondrá el stock descontado y marcará el pedido como
                cancelado.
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

/** Fecha legible en español para la marca de "preventa lista" (sin hora exacta). */
function formatearFechaCorta(iso: string): string {
  return formatearInstante(iso, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

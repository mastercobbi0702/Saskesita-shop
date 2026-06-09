"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  cambiarEstadoPedidoAction,
  guardarEnvioAction,
} from "@/lib/datos/acciones-envios";
import { estadosSiguientes, PAQUETERIAS } from "@/lib/envios";
import { etiquetaEstado } from "@/app/panel/_componentes/etiquetas";
import type { EstadoPedido, Paqueteria } from "@/types/database";

/**
 * Panel de acciones compartido para el detalle de pedido y la bandeja de
 * envíos: cambia el estado del pedido (según transiciones permitidas) y captura
 * paquetería + número de guía para marcarlo como enviado.
 *
 * Tras cada acción exitosa refresca la vista con `router.refresh()`.
 *
 * Modo `compacto`: variante reducida para listas (oculta títulos de sección).
 */

const ETIQUETA_PAQUETERIA: Record<Paqueteria, { texto: string; icono: string }> = {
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
}: {
  pedidoId: string;
  estadoActual: EstadoPedido;
  paqueteriaActual: Paqueteria | null;
  guiaActual: string | null;
  compacto?: boolean;
}) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const [paqueteria, setPaqueteria] = useState<Paqueteria | null>(
    paqueteriaActual,
  );
  const [guia, setGuia] = useState(guiaActual ?? "");

  const siguientes = estadosSiguientes(estadoActual);
  const finalizado = estadoActual === "entregado" || estadoActual === "cancelado";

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
      router.refresh();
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
      router.refresh();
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
      {/* Cambio de estado */}
      {!compacto ? <p className={tituloClases}>Cambiar estado</p> : null}
      {finalizado ? (
        <p className="rounded-[10px] border border-dashed border-linea bg-crema p-3 text-xs text-gris">
          Este pedido está {etiquetaEstado(estadoActual).toLowerCase()}; no
          admite más cambios de estado.
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {siguientes.map((est) => {
            const esCancelar = est === "cancelado";
            return (
              <button
                key={est}
                type="button"
                disabled={pendiente}
                onClick={() => cambiarEstado(est)}
                className={
                  esCancelar
                    ? "rounded-full border border-rojo bg-white px-4 py-1.5 text-xs text-rojo transition-colors hover:bg-[#fbedec] disabled:opacity-60"
                    : "rounded-full border border-dorado bg-white px-4 py-1.5 text-xs text-dorado-osc transition-colors hover:bg-[#fdf6ea] disabled:opacity-60"
                }
              >
                {esCancelar ? "✕ Cancelar pedido" : `→ ${etiquetaEstado(est)}`}
              </button>
            );
          })}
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
            Se guardará y el pedido pasará a {etiquetaEstado("enviado").toLowerCase()}.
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

      {pendiente ? <p className="text-xs text-gris">Procesando…</p> : null}
      {ok ? <p className="text-xs text-verde">{ok}</p> : null}
      {error ? <p className="text-xs text-rojo">{error}</p> : null}
    </div>
  );
}

import type { ReactNode } from "react";
import { etiquetaConcepto, fechaHoraPanel, intentoDe } from "@/lib/comprobantes/revision";
import type { FilaEsperando } from "@/lib/datos/comprobantes-admin";
import { pesos } from "@/lib/formato";
import { etiquetaMetodo } from "../../_componentes/etiquetas";
import { DatosClienta } from "./datos-clienta";
import { HistorialRondas } from "./historial-rondas";

/** Tarjeta de un pago pendiente sin ronda abierta; las acciones llegan como hijos. */
export function TarjetaEsperando({ fila, children }: { fila: FilaEsperando; children?: ReactNode }) {
  return (
    <li className="rounded-md border border-linea bg-white p-5">
      <DatosClienta fila={fila} />
      <p className="text-sm text-tinta">
        {etiquetaConcepto(fila.concepto)} · <span className="font-mono">{pesos(fila.monto)}</span> ·{" "}
        {etiquetaMetodo(fila.tipo)}
      </p>
      <p className="mt-1 text-xs text-gris">
        {fila.esperando_aviso
          ? "Esperando aviso: su plazo arranca cuando le avises que llegó."
          : fila.vence_en
            ? `Vence el ${fechaHoraPanel(fila.vence_en)}`
            : "Sin plazo"}
      </p>
      {fila.rondas_rechazadas > 0 ? (
        <p className="mt-1 text-xs text-gris">
          {intentoDe(fila.rondas_rechazadas)} · último motivo: {fila.ultimo_rechazo ?? "—"}
        </p>
      ) : null}
      <HistorialRondas previas={fila.previas} />
      {children}
    </li>
  );
}

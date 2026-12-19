import type { ReactNode } from "react";
import { etiquetaConcepto, fechaHoraPanel, inicialSinIntentos, intentoDe } from "@/lib/comprobantes/revision";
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
      {/* sin_subida también cuenta los 8 comprobantes: con menos de 3 rechazos no se lee «Intento n de 3». */}
      {fila.rondas_rechazadas > 0 || fila.sin_subida ? (
        <p className="mt-1 text-xs text-gris">
          {fila.sin_subida ? "Sin intentos" : intentoDe(fila.rondas_rechazadas)} · último motivo:{" "}
          {fila.ultimo_rechazo ?? "—"}
        </p>
      ) : null}
      {inicialSinIntentos(fila) ? (
        <p className="mt-2 text-xs text-tinta">
          {fila.clienta_escribio_en
            ? // Sin punto tras la fecha: ya termina en «a.m.» o «p.m.».
              `Te escribió el ${fechaHoraPanel(fila.clienta_escribio_en)} y el pedido ya no se cancela solo: ` +
              "adjunta su comprobante o cancélalo cuando lo resuelvas."
            : // shortcut: 72 h fijas (plazos.sin_intentos_espera_horas de la 0047); si cambia en Configuración, leerlo de la config.
              "Sin intentos: ya no puede subir comprobantes desde el sitio. Si te escribe " +
              (fila.vence_en ? `antes del ${fechaHoraPanel(fila.vence_en)}` : "antes de que venza su plazo") +
              ", márcalo y adjunta su comprobante. Si no te escribe, el pedido se cancela solo 72 h después de vencer."}
        </p>
      ) : null}
      <HistorialRondas previas={fila.previas} />
      {children}
    </li>
  );
}

import type { ReactNode } from "react";
import { etiquetaConcepto, fechaHoraPanel, intentoDe, restoDeRonda, semaforoRonda } from "@/lib/comprobantes/revision";
import type { FilaRonda } from "@/lib/datos/comprobantes-admin";
import { pesos } from "@/lib/formato";
import { DatosClienta } from "./datos-clienta";
import { HistorialRondas } from "./historial-rondas";
import { VisorComprobante } from "./visor-comprobante";

const ESTILO = {
  normal: "border-linea bg-white",
  ambar: "border-dorado bg-[#fdf6ea]",
  rojo: "border-rojo bg-[#fbedec]",
} as const;
const AVISO = { normal: "", ambar: " · Más de 24 h esperando", rojo: " · Más de 48 h esperando" } as const;

/** Tarjeta de una ronda en Por revisar o Pagos tardíos; las acciones llegan como hijos. */
export function TarjetaRonda({
  fila,
  children,
  numerosMismoArchivo = [],
}: {
  fila: FilaRonda;
  children?: ReactNode;
  /** Revisión rápida: los pedidos con el mismo archivo (spec panel-hoy §3, «mismo archivo que SK-…»). */
  numerosMismoArchivo?: string[];
}) {
  const semaforo = semaforoRonda(fila.ronda_desde);
  // B3-bis T23: tras un rechazo de «monto incompleto», esta ronda trae el resto, no el total.
  const resto = restoDeRonda(fila);
  return (
    <li data-semaforo={semaforo} className={`rounded-md border p-5 ${ESTILO[semaforo]}`}>
      <DatosClienta fila={fila} />
      <p className="text-sm text-tinta">
        {etiquetaConcepto(fila.concepto)} ·{" "}
        {resto ? (
          resto.texto
        ) : (
          <>
            <span className="font-mono">{pesos(fila.monto)}</span> esperado
          </>
        )}
      </p>
      {/* Rojo AA también sobre el fondo del semáforo rojo (#fbedec); `text-rojo` no llega a 4.5:1. */}
      {fila.la_clienta_cancelo ? (
        <p className="mt-1 text-xs font-medium text-[#9a4a4a]">La clienta canceló</p>
      ) : null}
      {fila.pedido_estado === "cancelado" && fila.motivo_cancelacion ? (
        <p className="mt-1 text-xs text-gris">Cancelado: {fila.motivo_cancelacion}</p>
      ) : null}
      <p className="mt-2 text-xs text-gris">
        Ronda {fila.ronda} · {fila.comprobantes.length} comprobante(s) · desde {fechaHoraPanel(fila.ronda_desde)} ·{" "}
        {intentoDe(fila.rondas_rechazadas)}
        {AVISO[semaforo]}
      </p>
      {fila.mismo_sha_otro_pedido ? (
        <p className="mt-1 text-xs font-medium text-[#9a4a4a]">
          ⚠ Mismo archivo que {numerosMismoArchivo.length > 0 ? numerosMismoArchivo.join(", ") : "otro pedido"}
        </p>
      ) : null}
      <HistorialRondas previas={fila.previas} />
      <ul className="mt-3 flex flex-wrap gap-3">
        {fila.comprobantes.map((c) => (
          <li key={c.id}>
            <VisorComprobante comprobante={c} />
          </li>
        ))}
      </ul>
      {children}
    </li>
  );
}

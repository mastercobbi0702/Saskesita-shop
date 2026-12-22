"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  confirmarRecibidoAction,
  solicitarCodigoCancelacionAction,
  solicitarDevolucionAction,
} from "@/lib/datos/acciones-mi-pedido";
import { conFallo } from "@/lib/errores/codigos";
import type { DevolverExistenciaMiPedido } from "@/lib/mi-pedido/tipos";
import { fechaHoraCentro } from "@/lib/plazos/formato";
import { ConfirmarConCodigo } from "./ConfirmarConCodigo";

const CAJA = "mt-4 rounded-[12px] border border-linea bg-crema p-5";

/**
 * «Tus piezas de existencia» (B4 T10, C/H8; T&C 8.1, D12 y D13): en un pedido mixto con
 * la preventa atrasada, lo de existencia ya salió y el pedido sigue esperando la preventa.
 * - «Ya las recibí» fija el día en que las recibió (desde ahí cuentan sus 5 días hábiles);
 *   no hay correo por eso: aquí se ve la fecha.
 * - «Quiero devolverlas» pide la devolución solo de esas piezas (la preventa no cambia),
 *   con el mismo código al correo que «Quiero devolverlo».
 * La BD decide si se puede (`puede`); con una devolución abierta, la caja «Tu devolución»
 * dice en qué va y aquí no se vuelve a ofrecer.
 */
export function DevolverExistencia({
  numero,
  d,
  porSesion,
  activo,
  abierta,
}: {
  numero: string;
  d: DevolverExistenciaMiPedido;
  porSesion: boolean;
  activo: boolean;
  /** Ya hay una devolución solicitada o recibida (su caja va aparte). */
  abierta: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();

  const recibidas = () =>
    iniciar(async () => {
      setError(null);
      const r = await conFallo(confirmarRecibidoAction(numero));
      if (!r.ok) return setError(r.error);
      router.refresh();
    });
  const hasta = d.devolver_hasta ? ` hasta el ${fechaHoraCentro(d.devolver_hasta)}` : "";

  return (
    <div className={CAJA}>
      <h3 className="mb-2 font-serif text-[16px] text-tinta">Tus piezas de existencia</h3>
      {d.entregada_en ? (
        <p className="text-[13.5px] text-tinta">{`Las recibiste el ${fechaHoraCentro(d.entregada_en)}.`}</p>
      ) : (
        <>
          <p className="text-[13.5px] text-gris">
            Cuando te lleguen, avísanos con «Ya las recibí»: desde ese día cuentan tus 5 días hábiles para devolverlas.
          </p>
          <button
            type="button"
            onClick={recibidas}
            disabled={pendiente}
            className="mt-3 inline-flex rounded-full border border-verde-osc px-5 py-2 text-[13px] font-semibold text-verde-osc disabled:opacity-60"
          >
            Ya las recibí
          </button>
        </>
      )}
      {d.puede ? (
        <>
          <p className="mt-3 text-[13.5px] text-gris">
            {`Puedes devolverlas${hasta}. Tú cubres el envío de regreso; en Acapulco también puedes entregarlas en un punto de entrega.`}
            {activo ? " Te devolvemos lo que pagaste por ellas; tu preventa no cambia." : ""}
          </p>
          <ConfirmarConCodigo
            porSesion={porSesion}
            textoBoton="Quiero devolverlas"
            textoConfirmar="Confirmar la devolución"
            listo="Registramos tu solicitud de devolución. Te escribimos con las instrucciones."
            pedirCodigo={() => solicitarCodigoCancelacionAction(numero)}
            confirmar={(codigo) => solicitarDevolucionAction(numero, codigo, d.item_ids)}
          />
        </>
      ) : !abierta && d.devolver_hasta ? (
        <p className="mt-3 text-[13.5px] text-tinta">{`Tu plazo para devolverlas terminó el ${fechaHoraCentro(d.devolver_hasta)}.`}</p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-3 rounded-[10px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {error}
        </p>
      ) : null}
    </div>
  );
}

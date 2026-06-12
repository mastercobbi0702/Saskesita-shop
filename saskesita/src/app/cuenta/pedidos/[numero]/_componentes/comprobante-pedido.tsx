"use client";

import { pesos } from "@/lib/formato";
import { SubirComprobante } from "../../../_componentes/subir-comprobante";

/**
 * Sección de subida de comprobante en el detalle de pedido del cliente
 * (Client Component). Se muestra cuando el pago inicial es transferencia manual
 * y sigue pendiente de validar.
 *
 * Reutiliza `<SubirComprobante>` para la subida real. Pinta los datos bancarios
 * (de la config pública, llegan como prop) y, si ya hay comprobante subido,
 * muestra el estado "recibido, validando" en vez del control de subida.
 */

type DatosBancarios = { banco: string; clabe: string; titular: string };

export function ComprobantePedido({
  pagoId,
  userId,
  monto,
  yaTieneComprobante,
  datosBancarios,
}: {
  /** Id del pago pendiente al que se asocia el comprobante. */
  pagoId: string;
  /** `auth.uid()` del cliente, para la ruta de Storage. */
  userId: string;
  /** Monto del pago pendiente, para el texto de la instrucción. */
  monto: number;
  /** ¿El pago ya tiene un comprobante subido? */
  yaTieneComprobante: boolean;
  /** Datos bancarios públicos (o null si no están configurados). */
  datosBancarios: DatosBancarios | null;
}) {
  return (
    <div className="px-6 py-5">
      {datosBancarios ? (
        <div className="mb-4 flex flex-col gap-2 text-[14px] text-tinta">
          <div className="flex justify-between gap-3">
            <span className="text-gris">Banco</span>
            <span>{datosBancarios.banco}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-gris">CLABE</span>
            <span className="rounded-[6px] border border-linea bg-white px-3 py-1 font-mono text-[15px] tracking-[0.06em] text-tinta">
              {datosBancarios.clabe}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-gris">Titular</span>
            <span>{datosBancarios.titular}</span>
          </div>
        </div>
      ) : (
        <p className="mb-4 text-[13.5px] text-gris">
          Pídenos los datos bancarios por WhatsApp para completar tu pago.
        </p>
      )}

      <p className="mb-4 text-[13.5px] text-gris">
        Transfiere <b className="text-tinta">{pesos(monto)}</b> y sube tu
        comprobante aquí para que validemos tu pago.
      </p>

      {yaTieneComprobante ? (
        <p
          role="status"
          className="rounded-[12px] border border-[#BFDCC4] bg-[#E6F1E8] px-4 py-3 text-[13.5px] text-verde"
        >
          ¡Comprobante recibido! Lo estamos validando. 💌
        </p>
      ) : (
        <SubirComprobante pagoId={pagoId} userId={userId} />
      )}
    </div>
  );
}

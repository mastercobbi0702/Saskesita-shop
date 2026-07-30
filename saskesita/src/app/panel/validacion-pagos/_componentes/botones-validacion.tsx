"use client";

import { useState, useTransition } from "react";
import { validarPagoAction } from "@/lib/datos/acciones-admin";
import type { ConceptoPago } from "@/types/database";

/**
 * Bloque de validación de un pago pendiente: etiqueta de concepto
 * ("Saldo de preventa" vs "Pago de pedido"), vista del comprobante y botones
 * Aprobar / Rechazar.
 *
 * El comprobante vive en un bucket PRIVADO, por lo que la página (Server
 * Component) genera la URL firmada y la pasa ya resuelta como
 * `comprobanteFirmadoUrl`; aquí solo se muestra. Si es null, se indica que el
 * cliente lo envió por WhatsApp.
 *
 * Al aprobar/rechazar llama a `validarPagoAction(pagoId, aprobar)` (funciona
 * igual para pagos de saldo y de pedido) y recarga la bandeja (recarga dura:
 * workaround del bug vercel/next.js#86055, ver `ejecutar`).
 */
export function BotonesValidacion({
  pagoId,
  concepto,
  comprobanteFirmadoUrl,
  comprobanteEsPdf,
}: {
  pagoId: string;
  concepto: ConceptoPago;
  /** URL firmada del comprobante (vigente unos minutos) o null si no hay. */
  comprobanteFirmadoUrl: string | null;
  /** true si el comprobante es un PDF (se muestra como enlace, no miniatura). */
  comprobanteEsPdf: boolean;
}) {
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const esSaldo = concepto === "saldo";

  function ejecutar(aprobar: boolean) {
    setError(null);
    startTransition(async () => {
      const res = await validarPagoAction(pagoId, aprobar);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      // Recarga DURA a propósito: en Next 16 (bug vercel/next.js#86055) el
      // router.refresh() dentro de la transición de un Server Action puede no
      // commitear nunca y el botón se queda en "Procesando…" aunque el pago SÍ
      // se validó. La recarga garantiza una bandeja fresca.
      window.location.reload();
    });
  }

  return (
    <div>
      {/* Etiqueta de concepto: distingue la liquidación de preventa. */}
      <div className="mb-3">
        <span
          className={`inline-block rounded-full border px-3 py-1 text-xs tracking-wide ${
            esSaldo
              ? "border-rosa-palo bg-rosa-suave text-rosa-vivo"
              : "border-dorado bg-[#fdf6ea] text-dorado-osc"
          }`}
        >
          {esSaldo ? "Saldo de preventa" : "Pago de pedido"}
        </span>
      </div>

      {/* Comprobante: miniatura clickeable, enlace a PDF o aviso de WhatsApp. */}
      <div className="mb-4">
        {comprobanteFirmadoUrl ? (
          comprobanteEsPdf ? (
            <a
              href={comprobanteFirmadoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-sm border border-linea bg-crema px-3 py-2 text-xs text-dorado-osc transition-colors hover:bg-[#fdf6ea]"
            >
              📄 Ver comprobante (PDF)
            </a>
          ) : (
            <a
              href={comprobanteFirmadoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-block"
              title="Ver comprobante en tamaño completo"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={comprobanteFirmadoUrl}
                alt="Comprobante de pago"
                className="h-32 w-auto rounded-sm border border-linea object-cover transition-opacity group-hover:opacity-90"
              />
              <span className="mt-1 block text-xs text-dorado-osc group-hover:underline">
                Ver comprobante →
              </span>
            </a>
          )
        ) : (
          <p className="rounded-sm border border-dashed border-linea bg-crema px-3 py-2 text-xs text-gris">
            Sin comprobante (el cliente lo envió por WhatsApp).
          </p>
        )}
      </div>

      <div className="flex gap-3">
        <button
          type="button"
          disabled={pendiente}
          onClick={() => ejecutar(true)}
          className="flex-1 rounded-sm border border-verde bg-verde px-4 py-2.5 text-sm text-white transition-colors hover:bg-verde/90 disabled:opacity-60"
        >
          ✓ Aprobar
        </button>
        <button
          type="button"
          disabled={pendiente}
          onClick={() => ejecutar(false)}
          className="flex-1 rounded-sm border border-rojo bg-white px-4 py-2.5 text-sm text-rojo transition-colors hover:bg-[#fbedec] disabled:opacity-60"
        >
          ✕ Rechazar
        </button>
      </div>
      {pendiente ? (
        <p role="status" className="mt-2 text-xs text-gris">
          Procesando…
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-xs text-rojo">
          {error}
        </p>
      ) : null}
    </div>
  );
}

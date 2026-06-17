"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { crearPagoSaldoAction } from "@/lib/datos/acciones-preventa";
import { pesos } from "@/lib/formato";
import type { EstadoLiquidacionPreventa } from "@/lib/datos/cuenta";
import { SubirComprobante } from "../../_componentes/subir-comprobante";

/**
 * Control de liquidación de una preventa (Client Component).
 *
 * Reemplaza el botón inerte del renglón de preventa. Según el estado derivado
 * por `estadoLiquidacionPreventa` (prop `estado`) muestra:
 *   - Sin llegada (`!listaParaLiquidar`): aviso inerte "Esperando llegada".
 *   - Lista y sin pago de saldo: botón "Liquidar saldo ($…)" → crea el pago y,
 *     al volver, muestra datos bancarios + el control para subir comprobante.
 *   - Saldo en revisión (`saldoPagoPendiente`): si no hay comprobante, permite
 *     subirlo; si ya hay, "Comprobante recibido, validando".
 *   - Liquidada (`saldoPagoAprobado`): "Liquidada ✓".
 *
 * La subida real del archivo la encapsula `<SubirComprobante>`; aquí solo se
 * orquesta el paso previo (generar el pago del saldo) y se pintan los datos
 * bancarios que llegan como prop desde el Server Component.
 */

/** Datos bancarios para la transferencia (de la config pública). */
type DatosBancarios = { banco: string; clabe: string; titular: string };

export function LiquidarPreventa({
  pedidoId,
  saldoPendiente,
  estado,
  userId,
  datosBancarios,
}: {
  /** Id del pedido cuya preventa se liquida. */
  pedidoId: string;
  /** Saldo pendiente a liquidar (para el texto del botón si aún no hay pago). */
  saldoPendiente: number;
  /** Estado derivado de la liquidación de la preventa. */
  estado: EstadoLiquidacionPreventa;
  /** `auth.uid()` del cliente, para la ruta de Storage del comprobante. */
  userId: string;
  /** Datos bancarios públicos (o null si la administradora no los configuró). */
  datosBancarios: DatosBancarios | null;
}) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // Pago de saldo recién creado en esta sesión (antes de que llegue el refresh).
  const [pagoLocal, setPagoLocal] = useState<{
    pagoId: string;
    monto: number;
  } | null>(null);

  // 1) Preventa aún sin llegar: aviso inerte, igual que hoy.
  if (!estado.listaParaLiquidar) {
    return (
      <span className="inline-block cursor-default rounded-full border border-linea bg-transparent px-[26px] py-[13px] text-[13px] uppercase tracking-[0.12em] text-gris">
        Esperando llegada
      </span>
    );
  }

  // 4) Saldo aprobado: preventa liquidada.
  if (estado.saldoPagoAprobado) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-[#BFDCC4] bg-[#E6F1E8] px-[26px] py-[13px] text-[13px] uppercase tracking-[0.08em] text-verde">
        Liquidada ✓
      </span>
    );
  }

  // 3) Saldo en revisión (pago pendiente, ya existe).
  if (estado.saldoPagoPendiente && estado.pagoSaldo) {
    return (
      <div className="w-full">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-[#E2C9DC] bg-[#F3E6EF] px-[16px] py-[7px] text-[12px] uppercase tracking-[0.08em] text-[#9a5a8a]">
          <span
            className="h-[7px] w-[7px] rounded-full bg-current"
            aria-hidden
          />
          Saldo en revisión
        </div>
        {estado.tieneComprobante ? (
          <p role="status" className="text-[13px] text-gris">
            Comprobante recibido, validando. Te avisaremos en cuanto quede
            liquidada. 💌
          </p>
        ) : (
          <PanelTransferencia
            monto={estado.pagoSaldo.monto}
            datosBancarios={datosBancarios}
          >
            <SubirComprobante pagoId={estado.pagoSaldo.id} userId={userId} />
          </PanelTransferencia>
        )}
      </div>
    );
  }

  // 2b) Pago de saldo recién creado en esta sesión (aún sin refrescar la lista):
  // mostramos directamente datos bancarios + subida de comprobante.
  if (pagoLocal) {
    return (
      <div className="w-full">
        <PanelTransferencia
          monto={pagoLocal.monto}
          datosBancarios={datosBancarios}
        >
          <SubirComprobante pagoId={pagoLocal.pagoId} userId={userId} />
        </PanelTransferencia>
      </div>
    );
  }

  // 2a) Lista y sin pago de saldo: botón para generar el pago del saldo.
  function liquidar() {
    setError(null);
    startTransition(async () => {
      const r = await crearPagoSaldoAction(pedidoId);
      if (r.ok) {
        setPagoLocal({ pagoId: r.pagoId, monto: r.monto });
        // Refrescamos para que el server reconozca el pago en próximos renders.
        router.refresh();
      } else {
        setError(r.error);
      }
    });
  }

  return (
    <div className="w-full">
      <button
        type="button"
        onClick={liquidar}
        disabled={pendiente}
        className="inline-flex items-center gap-2 rounded-full border border-rosa-vivo bg-rosa-vivo px-[28px] py-[13px] text-[13px] font-semibold uppercase tracking-[0.08em] text-white transition-all duration-200 hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pendiente ? "Generando…" : `Liquidar saldo (${pesos(saldoPendiente)})`}
      </button>
      {error ? (
        <p
          role="alert"
          className="mt-2 rounded-[12px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[12.5px] text-rojo"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * Panel con los datos bancarios para la transferencia + el control de subida
 * que reciba como `children`. Compartido por los dos casos que muestran la
 * instrucción de pago (pago recién creado y pago pendiente sin comprobante).
 */
function PanelTransferencia({
  monto,
  datosBancarios,
  children,
}: {
  monto: number;
  datosBancarios: DatosBancarios | null;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[16px] border border-linea bg-crema p-5">
      <h4 className="mb-1 font-serif text-[16px] text-tinta">
        Transfiere {pesos(monto)} para liquidar
      </h4>
      {datosBancarios ? (
        <div className="mt-3 flex flex-col gap-2 text-[13.5px] text-tinta">
          <div className="flex justify-between gap-3">
            <span className="text-gris">Banco</span>
            <span>{datosBancarios.banco}</span>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-gris">CLABE</span>
            <span className="rounded-[6px] border border-linea bg-white px-3 py-1 font-mono text-[14px] tracking-[0.06em] text-tinta">
              {datosBancarios.clabe}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-gris">Titular</span>
            <span>{datosBancarios.titular}</span>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-[13px] text-gris">
          Pídenos los datos bancarios por WhatsApp para completar tu pago.
        </p>
      )}
      <p className="mt-4 mb-3 text-[13px] text-gris">
        Transfiere el saldo y sube tu comprobante aquí. Lo validamos y dejamos
        tu pieza lista para envío.
      </p>
      {children}
    </div>
  );
}

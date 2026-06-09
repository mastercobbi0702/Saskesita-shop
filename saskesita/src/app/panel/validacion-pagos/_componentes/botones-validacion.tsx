"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { validarPagoAction } from "@/lib/datos/acciones-admin";

/**
 * Botones Aprobar / Rechazar para un pago pendiente. Llama a
 * `validarPagoAction` y refresca la lista con `router.refresh()`.
 */
export function BotonesValidacion({ pagoId }: { pagoId: string }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function ejecutar(aprobar: boolean) {
    setError(null);
    startTransition(async () => {
      const res = await validarPagoAction(pagoId, aprobar);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div>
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
        <p className="mt-2 text-xs text-gris">Procesando…</p>
      ) : null}
      {error ? <p className="mt-2 text-xs text-rojo">{error}</p> : null}
    </div>
  );
}

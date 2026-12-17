"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { quitarMiDireccion } from "./acciones-datos";

/**
 * «Quitar» de una dirección guardada en Mis datos (0045 §3). Borra con la
 * sesión de la clienta y refresca la página; si falla, lo dice junto al botón.
 * El nombre accesible lleva la calle para distinguir un «Quitar» de otro.
 */
export function BotonQuitarDireccion({ id, calle }: { id: string; calle: string }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function quitar() {
    setError(null);
    startTransition(async () => {
      const r = await quitarMiDireccion(id);
      if (r.ok) router.refresh();
      else setError(r.error);
    });
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={quitar}
        disabled={pendiente}
        className="text-[12px] font-semibold uppercase tracking-[0.12em] text-[#4a463f] underline underline-offset-4 transition-opacity hover:opacity-80 disabled:opacity-60"
      >
        {pendiente ? "Quitando…" : "Quitar"}
        <span className="sr-only"> la dirección {calle}</span>
      </button>
      {error ? (
        <p role="alert" className="mt-2 text-[12.5px] text-rojo">
          {error}
        </p>
      ) : null}
    </div>
  );
}

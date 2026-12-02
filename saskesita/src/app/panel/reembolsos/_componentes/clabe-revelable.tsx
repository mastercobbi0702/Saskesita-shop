"use client";

import { useState, useTransition } from "react";
import { verClabeAction } from "@/lib/datos/acciones-compensaciones";
import { conFallo } from "@/lib/errores/codigos";
import { CLASES } from "../../_componentes/accion-panel";

/**
 * CLABE de un reembolso (spec §8.2): la página solo trae los últimos 4 dígitos.
 * «Mostrar» la pide al servidor; «Copiar» llama a writeText en el mismo toque,
 * sin `await` antes (Safari solo copia si sale directo del gesto).
 */
export function ClabeRevelable({ compensacionId, ultimos4 }: { compensacionId: string; ultimos4: string | null }) {
  const [clabe, setClabe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiada, setCopiada] = useState(false);
  const [pendiente, iniciar] = useTransition();

  function mostrar() {
    setError(null);
    iniciar(async () => {
      // conFallo: un origen ajeno o una red caída no deben mandar el panel al error.tsx.
      const r = await conFallo(verClabeAction(compensacionId));
      if (!r.ok) {
        setError(r.error);
        return;
      }
      setClabe(r.datos.clabe);
    });
  }

  function copiar() {
    if (!clabe) return;
    navigator.clipboard.writeText(clabe).then(
      () => setCopiada(true),
      () => setError("No se pudo copiar: selecciónala y cópiala a mano."),
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="font-mono text-sm text-tinta" aria-live="polite">
        {clabe ?? `CLABE terminada en ${ultimos4 ?? "····"}`}
      </span>
      {clabe ? (
        <button type="button" onClick={copiar} className={CLASES.secundario}>
          {copiada ? "Copiada ✓" : "Copiar CLABE"}
        </button>
      ) : (
        <button type="button" onClick={mostrar} disabled={pendiente} className={CLASES.secundario}>
          {pendiente ? "Mostrando…" : "Mostrar CLABE"}
        </button>
      )}
      {error ? (
        // #9a4a4a y no text-rojo: AA también sobre #fbedec, el fondo del semáforo rojo (preflight, sección A).
        <p role="alert" className="w-full text-xs text-[#9a4a4a]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

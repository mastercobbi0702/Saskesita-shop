"use client";

import { useState, useTransition } from "react";
import { conFallo } from "@/lib/errores/codigos";
import { empaquetarAviso } from "./aviso-guardado";
import { pedirConfirmacion, type Confirmacion } from "./confirmacion";

/** Lo que se anuncia después de la recarga dura (revisión rápida, spec panel-hoy §3). */
export const CLAVE_AVISO = "sk-panel-aviso";

function guardarAviso(texto: string) {
  try {
    // Con el origen de ESTE documento: solo lo consume el recargado (aviso-guardado.ts).
    sessionStorage.setItem(CLAVE_AVISO, empaquetarAviso(texto, performance.timeOrigin, Date.now()));
  } catch {
    // Sin almacenamiento (modo privado estricto): la acción se hizo; solo no se anuncia.
  }
}

/**
 * Patrón común de los botones del panel: confirma con el diálogo del panel (opcional), corre la Server
 * Action, muestra su error o hace la recarga DURA. La recarga es el workaround
 * del bug vercel/next.js#86055: `router.refresh()` dentro de la transición de
 * un Server Action puede no commitear nunca y el botón se queda en «Procesando…».
 */
export function useAccionPanel() {
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  /** `aviso`: lo que se anuncia tras la recarga; como función, se arma con lo que respondió la acción. */
  function ejecutar<R extends { ok: boolean; error?: string }>(
    accion: () => Promise<R>,
    confirmar?: string | Confirmacion,
    aviso?: string | ((r: R) => string),
  ) {
    setError(null);
    void (async () => {
      // Spec panel-hoy §4: el diálogo del panel dice qué va a pasar (nunca el confirm del navegador).
      if (confirmar && !(await pedirConfirmacion(confirmar))) return;
      iniciar(async () => {
        // conFallo: un origen ajeno o una red caída no deben mandar el panel al error.tsx.
        const r = await conFallo(accion());
        if (!r.ok) {
          setError(r.error ?? "No se pudo completar la acción.");
          return;
        }
        const texto = typeof aviso === "function" ? aviso(r as R) : aviso;
        if (texto) guardarAviso(texto);
        window.location.reload();
      });
    })();
  }

  return { pendiente, error, ejecutar, avisar: setError };
}

export function MensajesAccion({
  pendiente,
  error,
}: {
  pendiente: boolean;
  error: string | null;
}) {
  return (
    <>
      {pendiente ? (
        <p role="status" className="mt-2 text-xs text-gris">
          Procesando…
        </p>
      ) : null}
      {error ? (
        // #9a4a4a y no text-rojo: AA también sobre #fbedec, el fondo del semáforo rojo de una tarjeta.
        <p role="alert" className="mt-2 text-xs text-[#9a4a4a]">
          {error}
        </p>
      ) : null}
    </>
  );
}

/**
 * Clases de los controles del panel (las mismas que ya usaba cada pantalla).
 * `campo` NO lleva `outline-none`: el anillo rosa global de `globals.css`
 * (`:focus-visible`, especificidad 0) es el indicador de foco AA; el borde
 * dorado solo (2.26:1 sobre blanco) no alcanza los 3:1.
 */
export const CLASES = {
  primario:
    "rounded-full border border-rosa-vivo bg-rosa-vivo px-4 py-2 text-sm text-white transition-colors hover:bg-rosa-vivo/90 disabled:opacity-60",
  aprobar:
    "rounded-sm border border-verde bg-verde px-4 py-2 text-sm text-white transition-colors hover:bg-verde/90 disabled:opacity-60",
  secundario:
    "rounded-full border border-dorado bg-white px-4 py-1.5 text-xs text-dorado-osc transition-colors hover:bg-[#fdf6ea] disabled:opacity-60",
  peligro:
    "rounded-full border border-rojo bg-white px-4 py-2 text-sm text-rojo transition-colors hover:bg-[#fbedec] disabled:opacity-60",
  campo:
    "w-full rounded-[10px] border border-linea bg-white px-3 py-2 text-sm text-tinta placeholder:text-gris focus:border-rosa-vivo disabled:opacity-60",
  etiqueta: "mb-1 block text-xs text-gris",
  titulo: "mb-2 text-xs uppercase tracking-wider text-gris",
} as const;

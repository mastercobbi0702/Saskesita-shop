"use client";

import { useEffect, useRef, useState } from "react";

/** Lo que dice el diálogo (spec panel-hoy §4): qué va a pasar, con números. */
export interface Confirmacion {
  titulo?: string;
  texto: string;
  /** Si viene, hay que escribirlo tal cual para confirmar (p. ej. el nombre del producto). */
  escribir?: string;
  /** Texto del botón que confirma. */
  boton?: string;
}

let abrir: ((c: Confirmacion) => Promise<boolean>) | null = null;

/**
 * Pide confirmación con el diálogo del panel, nunca con el confirm del navegador. Resuelve
 * false si se cancela, con Escape o si el diálogo no está montado (el layout del
 * panel siempre lo monta).
 */
export function pedirConfirmacion(c: Confirmacion | string): Promise<boolean> {
  return abrir ? abrir(typeof c === "string" ? { texto: c } : c) : Promise.resolve(false);
}

/**
 * Un solo `<dialog>` modal para todo el panel: fondo inerte, Escape lo cierra y
 * el foco regresa al botón que lo abrió.
 */
export function ConfirmacionesPanel() {
  const dialogo = useRef<HTMLDialogElement>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const origen = useRef<HTMLElement | null>(null);
  const [actual, setActual] = useState<Confirmacion | null>(null);
  const [escrito, setEscrito] = useState("");

  useEffect(() => {
    abrir = (c) =>
      new Promise<boolean>((resolve) => {
        resolver.current?.(false); // una que quedara abierta se da por cancelada
        origen.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        resolver.current = resolve;
        setEscrito("");
        setActual(c);
      });
    return () => {
      abrir = null;
    };
  }, []);

  useEffect(() => {
    const d = dialogo.current;
    if (!actual || !d) return;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("[data-foco-inicial]")?.focus();
  }, [actual]);

  function terminar(ok: boolean) {
    const r = resolver.current;
    resolver.current = null;
    r?.(ok);
    dialogo.current?.close();
  }

  const listo = !actual?.escribir || escrito.trim() === actual.escribir.trim();

  return (
    <dialog
      ref={dialogo}
      data-confirmacion
      aria-modal="true"
      aria-labelledby="confirmacion-titulo"
      aria-describedby="confirmacion-texto"
      onClose={() => {
        resolver.current?.(false);
        resolver.current = null;
        setActual(null);
        origen.current?.focus();
      }}
      className="m-auto w-[min(92vw,28rem)] rounded-[10px] border border-linea bg-white p-0 text-tinta backdrop:bg-tinta/40"
    >
      {actual ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (listo) terminar(true);
          }}
          className="p-6"
        >
          <h2 id="confirmacion-titulo" className="font-serif text-lg">
            {actual.titulo ?? "Antes de seguir"}
          </h2>
          <p id="confirmacion-texto" className="mt-2 text-sm text-gris">
            {actual.texto}
          </p>
          {actual.escribir ? (
            <label className="mt-4 block">
              <span className="mb-1 block text-xs text-gris">Escribe «{actual.escribir}» para confirmar</span>
              <input
                data-foco-inicial
                value={escrito}
                onChange={(e) => setEscrito(e.target.value)}
                autoComplete="off"
                className="w-full rounded-[10px] border border-linea px-3 py-2 text-sm text-tinta focus:border-rosa-vivo"
              />
            </label>
          ) : null}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              data-foco-inicial={actual.escribir ? undefined : true}
              onClick={() => terminar(false)}
              className="min-h-11 rounded-full border border-linea bg-white px-4 text-sm text-tinta"
            >
              No, volver
            </button>
            <button
              type="submit"
              data-confirmar
              disabled={!listo}
              className="min-h-11 rounded-full bg-rosa-vivo px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {actual.boton ?? "Sí, continuar"}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}

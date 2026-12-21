"use client";

import { useEffect } from "react";

/**
 * Límite de error de segmento (error boundary). Muestra un mensaje amable y
 * un botón para reintentar. `retry` (estable desde Next 16.3; antes
 * `unstable_retry`, que ya no llega) vuelve a pedir la página al servidor;
 * `reset` solo redibuja la misma respuesta con el error y queda de respaldo.
 */
export default function Error({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  retry?: () => void;
}) {
  useEffect(() => {
    // Registramos el error en consola (un servicio de monitoreo iría aquí).
    console.error(error);
  }, [error]);

  const reintentar = () => (retry ?? reset)();

  return (
    <main id="contenido" tabIndex={-1} className="flex flex-1 items-center justify-center bg-fondo px-7 py-24">
      <div className="max-w-[460px] text-center">
        <div className="mb-4 text-[72px] leading-none" aria-hidden>
          ✦
        </div>
        <p className="font-serif text-[15px] uppercase tracking-[0.18em] text-rosa-vivo">
          Algo salió mal
        </p>
        <h1 className="mb-4 mt-2 font-serif text-[30px] font-semibold text-tinta">
          Ups, ocurrió un error
        </h1>
        <p className="mb-8 text-[15px] leading-relaxed text-gris">
          No pudimos cargar esta sección. Por favor, inténtalo de nuevo en un
          momento.
        </p>
        <button
          type="button"
          onClick={reintentar}
          className="rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-3 text-[13.5px] font-semibold uppercase tracking-[0.08em] text-white hover:opacity-90"
        >
          Reintentar
        </button>
      </div>
    </main>
  );
}

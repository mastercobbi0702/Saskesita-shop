"use client";

import { useEffect } from "react";

/**
 * Límite de error de la tienda: vive dentro del layout (tienda), así que el
 * encabezado y el pie siguen visibles y el `<main>` lo pone el layout. En
 * Next 16 la API recomendada es `unstable_retry`; `reset` queda de respaldo.
 */
export default function ErrorTienda({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const reintentar = () => (unstable_retry ?? reset)();

  return (
    <div className="flex flex-1 items-center justify-center bg-fondo px-7 py-24">
      <div className="max-w-[460px] text-center">
        <div className="mb-4 text-[72px] leading-none" aria-hidden>
          🌸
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
    </div>
  );
}

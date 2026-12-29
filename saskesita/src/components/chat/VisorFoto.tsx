"use client";

import { useEffect, useRef } from "react";

/**
 * Una foto del chat en grande (diseño 4.3): un <dialog> nativo, como ZoomFoto. Esc o «Cerrar» lo cierran y
 * el navegador devuelve el foco a la miniatura.
 */
export function VisorFoto({ src, alt, alCerrar }: { src: string; alt: string; alCerrar: () => void }) {
  const dialogo = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialogo.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogo}
      aria-label={alt}
      onClose={alCerrar}
      className="m-auto max-h-[92vh] w-[min(94vw,900px)] max-w-none overflow-hidden rounded-[16px] border border-linea bg-crema p-0 backdrop:bg-tinta/70"
    >
      <form method="dialog" className="flex justify-end p-3">
        <button className="rounded-full border border-linea bg-white px-4 py-2 text-[13px] font-semibold text-tinta hover:border-rosa-vivo">
          Cerrar
        </button>
      </form>
      {/* eslint-disable-next-line @next/next/no-img-element -- la ruta propia responde 302 a una URL firmada (diseño 8) */}
      <img src={src} alt={alt} className="mx-auto block max-h-[80vh] w-auto object-contain px-3 pb-3" />
    </dialog>
  );
}

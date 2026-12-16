"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

/**
 * Zoom de la ficha (Sección 3 §8; supuesto S13). Es un fragmento aparte: lo
 * descarga `BotonZoom` al tocar la foto y el trinquete mide que pese ≤ 4 KB br
 * (lo encuentra por la marca `data-zoom-foto`). Abre un <dialog> nativo: en
 * escritorio, una lupa ×2.5 sigue al cursor; en el celular se pellizca con el
 * zoom del navegador. Esc o «Cerrar» lo cierran y el foco vuelve al botón.
 */
export default function ZoomFoto({
  src,
  alt,
  alCerrar,
}: {
  src: string;
  alt: string;
  alCerrar: () => void;
}) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [origen, setOrigen] = useState<string | null>(null);

  useEffect(() => {
    dialogo.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialogo}
      data-zoom-foto
      aria-label={alt}
      onClose={alCerrar}
      className="m-auto h-[min(92vh,900px)] w-[min(94vw,900px)] max-w-none overflow-hidden rounded-[16px] border border-linea bg-crema p-0 backdrop:bg-tinta/70"
    >
      <form method="dialog" className="absolute right-3 top-3 z-[1]">
        <button className="rounded-full border border-linea bg-white px-4 py-2 text-[13px] font-semibold text-tinta hover:border-rosa-vivo">
          Cerrar
        </button>
      </form>
      <div
        className="relative h-full w-full touch-pinch-zoom overflow-hidden"
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const r = e.currentTarget.getBoundingClientRect();
          setOrigen(`${((e.clientX - r.left) / r.width) * 100}% ${((e.clientY - r.top) / r.height) * 100}%`);
        }}
        onPointerLeave={() => setOrigen(null)}
      >
        <Image
          src={src}
          alt={alt}
          fill
          sizes="(min-width: 960px) 900px, 94vw"
          className="object-contain"
          // CSSOM en el cliente (este componente nunca se pinta en el servidor): la CSP no cambia.
          style={origen ? { transform: "scale(2.5)", transformOrigin: origen } : undefined}
        />
      </div>
    </dialog>
  );
}

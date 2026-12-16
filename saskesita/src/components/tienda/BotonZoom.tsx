"use client";

import { useState, type ComponentType } from "react";
import Icono from "@/components/ui/Icono";

type PropsZoom = { src: string; alt: string; alCerrar: () => void };

/**
 * Botón que cubre una foto de la ficha (Sección 3 §8). Al tocarlo descarga el
 * fragmento del zoom con `import()` (fuera del presupuesto previo al LCP) y lo
 * abre. La lupa de la esquina es decorativa: el nombre lo da el aria-label.
 */
export default function BotonZoom({ src, alt, numero }: { src: string; alt: string; numero: number }) {
  const [Zoom, setZoom] = useState<ComponentType<PropsZoom> | null>(null);
  const [abierto, setAbierto] = useState(false);

  async function abrir() {
    if (!Zoom) {
      const { default: ZoomFoto } = await import("@/components/tienda/ZoomFoto");
      setZoom(() => ZoomFoto);
    }
    setAbierto(true);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void abrir()}
        aria-label={`Ampliar foto ${numero}`}
        className="absolute inset-0 z-[1] cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-3px] focus-visible:outline-rosa-vivo"
      >
        <span
          aria-hidden
          className="absolute bottom-3 right-3 inline-flex h-9 w-9 items-center justify-center rounded-full border border-linea bg-white/90 text-tinta"
        >
          <Icono nombre="ampliar" />
        </span>
      </button>
      {abierto && Zoom ? <Zoom src={src} alt={alt} alCerrar={() => setAbierto(false)} /> : null}
    </>
  );
}

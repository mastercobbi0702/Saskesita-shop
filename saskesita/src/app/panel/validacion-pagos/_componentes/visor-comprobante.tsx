"use client";

import { useState } from "react";
import { esPdf } from "@/lib/comprobantes/revision";
import type { ComprobanteRonda } from "@/lib/datos/comprobantes-admin";

/**
 * Visor de un comprobante (spec §8.1). Imagen con zoom; el PDF se abre en otra
 * pestaña con un `<a target="_blank">` simple (Safari móvil). Las dos usan la
 * ruta firmada del panel, nunca una URL de Storage en el HTML. Distingue «sin
 * archivo (nota: …)» de «no se pudo cargar».
 */
export function VisorComprobante({ comprobante: c }: { comprobante: ComprobanteRonda }) {
  const [fallo, setFallo] = useState(false);
  const [zoom, setZoom] = useState(false);
  const ruta = `/panel/comprobantes/${c.id}/archivo`;

  if (!c.archivo_url) {
    return (
      <p className="rounded-sm border border-dashed border-linea bg-crema px-3 py-2 text-xs text-gris">
        Sin archivo (nota: {c.nota ?? "—"})
      </p>
    );
  }
  if (esPdf(c)) {
    return (
      <a
        href={ruta}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-sm border border-linea bg-crema px-3 py-2 text-xs text-dorado-osc hover:bg-[#fdf6ea]"
      >
        📄 Ver comprobante (PDF)
      </a>
    );
  }
  if (fallo) {
    // Tono de rojo AA sobre #fbedec (5.34); `text-rojo` daba 4.14 (preflight, sección A).
    return (
      <p role="alert" className="rounded-sm border border-rojo/40 bg-[#fbedec] px-3 py-2 text-xs text-[#9a4a4a]">
        No se pudo cargar el comprobante.{" "}
        <a href={ruta} target="_blank" rel="noopener noreferrer" className="underline">
          Intentar abrirlo
        </a>
      </p>
    );
  }
  return (
    <figure>
      <button
        type="button"
        onClick={() => setZoom(!zoom)}
        // Un botón cuyo nombre cambia no lleva además aria-pressed: se anunciaría dos veces el estado.
        aria-label={zoom ? "Reducir comprobante" : "Ampliar comprobante"}
        className="block"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={ruta}
          alt="Comprobante de pago"
          // Si la imagen falló antes de hidratar, onError ya no llega: se revisa al montar.
          ref={(el) => {
            if (el && el.complete && el.naturalWidth === 0) setFallo(true);
          }}
          onError={() => setFallo(true)}
          className={
            zoom
              ? "w-full max-w-2xl rounded-sm border border-linea"
              : "h-40 w-auto rounded-sm border border-linea object-cover"
          }
        />
      </button>
      <figcaption className="mt-1 text-xs">
        <a href={ruta} target="_blank" rel="noopener noreferrer" className="text-dorado-osc hover:underline">
          Abrir en otra pestaña →
        </a>
      </figcaption>
    </figure>
  );
}

"use client";

import { useEffect, useState } from "react";
import type { Paqueteria } from "@/types/database";
import { rastreadorDe } from "@/lib/rastreo";

/**
 * Botón "Rastrear mi pedido" que abre el rastreador de la paquetería.
 *
 * Cuando la paquetería no acepta la guía en la URL (Estafeta, Correos), el
 * enlace lleva a su página oficial y se ofrece un botón para copiar la guía,
 * que es justo lo que el cliente tendría que teclear al llegar.
 */
export default function BotonRastreo({
  paqueteria,
  guia,
}: {
  paqueteria: Paqueteria | null;
  guia: string;
}) {
  const [copiado, setCopiado] = useState(false);
  const rastreador = rastreadorDe(paqueteria);

  // El aviso de "copiado" se borra solo; el temporizador se limpia al salir.
  useEffect(() => {
    if (!copiado) return;
    const t = setTimeout(() => setCopiado(false), 2500);
    return () => clearTimeout(t);
  }, [copiado]);

  if (!rastreador) return null;

  async function copiarGuia() {
    try {
      await navigator.clipboard.writeText(guia);
      setCopiado(true);
    } catch {
      /* Sin permiso de portapapeles: la guía sigue visible para copiarla a mano. */
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={rastreador.url(guia)}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 rounded-sm border border-rosa-vivo bg-rosa-vivo px-4 py-2 text-[13px] text-white transition-colors hover:bg-rosa-osc"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-4 w-4"
          aria-hidden
        >
          <path d="M3 7.5h11v9H3z" />
          <path d="M14 10.5h4l3 3v3h-7z" />
          <circle cx="7" cy="17.5" r="1.6" />
          <circle cx="17" cy="17.5" r="1.6" />
        </svg>
        Rastrear en {rastreador.nombre}
      </a>

      {!rastreador.directo ? (
        <>
          <button
            type="button"
            onClick={copiarGuia}
            className="inline-flex items-center rounded-sm border border-linea bg-white px-3 py-2 text-[13px] text-tinta transition-colors hover:border-dorado"
          >
            Copiar guía
          </button>
          {/* Confirmación anunciada a lectores de pantalla. */}
          <span role="status" aria-live="polite" className="text-[13px] text-verde">
            {copiado ? "¡Guía copiada!" : ""}
          </span>
        </>
      ) : null}
    </div>
  );
}

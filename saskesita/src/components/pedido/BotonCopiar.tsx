"use client";

import { useState } from "react";
import Icono from "@/components/ui/Icono";

/**
 * Copiar CLABE, monto o concepto (Sección 3 §3, pieza 10). El botón dice
 * «¡Copiada!»/«¡Copiado!» con una palomita que aparece con transform y
 * opacity (supuesto S5); la región de estado lo anuncia. Si el navegador no
 * deja copiar, lo dice para que se copie a mano.
 */
export default function BotonCopiar({
  valor,
  que,
  listo = "¡Copiado!",
}: {
  valor: string;
  /** Lo que se copia, para el nombre del botón: «CLABE», «Monto», «Concepto». */
  que: string;
  listo?: string;
}) {
  const [estado, setEstado] = useState<"" | "ok" | "error">("");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(valor);
      setEstado("ok");
      window.setTimeout(() => setEstado(""), 2500);
    } catch {
      setEstado("error");
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void copiar()}
        className="inline-flex min-h-6 items-center gap-1 rounded-full border border-linea bg-white px-3 py-1 text-[12px] font-semibold text-rosa-osc hover:border-rosa-vivo focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rosa-vivo"
      >
        {estado === "ok" ? (
          <>
            <Icono nombre="palomita" className="sk-palomita h-[1.1em] w-[1.1em] text-verde-osc" />
            {listo}
          </>
        ) : (
          <>
            <Icono nombre="copiar" />
            {estado === "error" ? "No se pudo copiar" : "Copiar"}
          </>
        )}
        <span className="sr-only"> {que}</span>
      </button>
      <span role="status" className="sr-only">
        {estado === "ok" ? `${que}: ${listo}` : ""}
      </span>
    </>
  );
}

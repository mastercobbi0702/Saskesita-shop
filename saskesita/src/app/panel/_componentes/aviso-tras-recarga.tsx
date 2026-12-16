"use client";

import { useEffect, useState } from "react";
import { CLAVE_AVISO } from "./accion-panel";

/**
 * Después de la recarga dura (bug de Next #86055): anuncia lo que se hizo en un
 * `role="status"` y lleva el foco al `h1` de la página (spec panel-hoy §3).
 */
export function AvisoTrasRecarga({ sufijo }: { sufijo?: string }) {
  const [texto, setTexto] = useState("");
  useEffect(() => {
    let guardado: string | null = null;
    try {
      guardado = sessionStorage.getItem(CLAVE_AVISO);
      sessionStorage.removeItem(CLAVE_AVISO);
    } catch {
      return; // sin almacenamiento no hay aviso
    }
    if (!guardado) return;
    setTexto(sufijo ? `${guardado} · ${sufijo}` : guardado);
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [sufijo]);
  return (
    <p role="status" data-aviso-recarga className="mt-1 min-h-6 text-sm text-verde">
      {texto}
    </p>
  );
}

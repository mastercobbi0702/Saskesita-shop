"use client";

import { useEffect, useState } from "react";
import { restante } from "@/lib/tienda/contador";

/**
 * Contador de cierre (Sección 3 §3, pieza 7; < 1 KB; supuesto S18). En el
 * servidor no pinta nada (0 KB antes del LCP); después de hidratar dice
 * « · faltan …» con role="timer", fuera de regiones vivas. Con «reducir
 * movimiento», por minuto y sin segundos. La fecha absoluta la escribe quien
 * lo monta (fase 5, junto a `textoCierre`).
 */
export default function ContadorCierre({ cierreEn }: { cierreEn: string }) {
  const [texto, setTexto] = useState<string | null>(null);
  useEffect(() => {
    const porMinuto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tic = () => setTexto(restante(cierreEn, Date.now(), !porMinuto));
    tic();
    const id = window.setInterval(tic, porMinuto ? 60_000 : 1_000);
    return () => window.clearInterval(id);
  }, [cierreEn]);
  if (!texto) return null;
  return (
    <span role="timer" className="tabular-nums">
      {" "}
      · faltan {texto}
    </span>
  );
}

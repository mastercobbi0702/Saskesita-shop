"use client";

import { useEffect, useState } from "react";
import Chispas from "@/components/tienda/Chispas";
import Mascota from "@/components/tienda/Mascota";
import type { MomentoMascota } from "@/lib/stickers";

/**
 * Mascota del héroe (Sección 3 §6): se monta después del evento `load`, así
 * ningún adorno compite con la foto del LCP (0 KB de adornos antes del LCP,
 * Sección 6 E9). Se mece una vez y trae sus chispas.
 */
export default function MascotaTrasCarga({
  momento,
  tamano,
  className = "",
  chispas = true,
}: {
  momento: MomentoMascota;
  tamano: number;
  className?: string;
  /** Las chispas acompañan a la mascota; los estados vacíos y tristes van sin ellas. */
  chispas?: boolean;
}) {
  const [lista, setLista] = useState(false);
  useEffect(() => {
    // `load` puede llegar antes del primer pintado (CPU lenta) y el LCP aún no existe: dos cuadros después ya hay uno.
    const alCargar = () => requestAnimationFrame(() => requestAnimationFrame(() => setLista(true)));
    if (document.readyState === "complete") alCargar();
    else {
      window.addEventListener("load", alCargar, { once: true });
      return () => window.removeEventListener("load", alCargar);
    }
  }, []);
  if (!lista) return null;
  return (
    <span className={`pointer-events-none absolute ${className}`.trim()}>
      <Mascota momento={momento} tamano={tamano} balanceo className="relative" />
      {chispas ? <Chispas /> : null}
    </span>
  );
}

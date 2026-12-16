"use client";

import { useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";

/**
 * Foco tras filtrar (Sección 6 §2.2). Next 16 no mueve el foco al navegar y
 * los enlaces del catálogo llevan scroll={false}. Si el foco cayó a <body>
 * (porque se quitó el chip que lo tenía) o estaba en la paginación, lo lleva
 * al título de resultados. Un filtro o una pestaña conservan su foco.
 * Sin Suspense: la página es dinámica y useSearchParams no suspende.
 */
export default function FocoTrasNavegar() {
  const parametros = useSearchParams().toString();
  const primera = useRef(true);

  useEffect(() => {
    if (primera.current) {
      primera.current = false;
      return;
    }
    const activo = document.activeElement;
    if (activo && activo !== document.body && !activo.closest("[data-paginacion]")) return;
    const titulo = document.getElementById("resultados");
    titulo?.focus({ preventScroll: true });
    titulo?.scrollIntoView({ block: "start" });
  }, [parametros]);

  return null;
}

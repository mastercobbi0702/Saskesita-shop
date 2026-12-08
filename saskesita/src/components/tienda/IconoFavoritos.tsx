"use client";

import Link from "next/link";
import { useFavoritos } from "@/lib/favoritos/contexto";

/**
 * Ícono de favoritos en el encabezado, con globo de conteo.
 * El globo solo aparece tras leer localStorage (`cargado`) para que el render
 * del servidor y el del cliente coincidan (sin error de hidratación).
 */
export default function IconoFavoritos() {
  const { conteo, cargado } = useFavoritos();

  return (
    <Link
      prefetch={false}
      href="/favoritos"
      title="Favoritos"
      aria-label={conteo > 0 ? `Favoritos (${conteo})` : "Favoritos"}
      className="relative inline-flex min-h-6 min-w-6 items-center justify-center transition-colors hover:text-dorado"
    >
      <span aria-hidden="true">♡</span>
      {cargado && conteo > 0 && (
        <span className="absolute -right-2 -top-2 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rosa-vivo px-1 text-[10px] font-bold leading-none text-white">
          {conteo}
        </span>
      )}
    </Link>
  );
}

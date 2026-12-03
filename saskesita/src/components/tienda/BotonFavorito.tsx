"use client";

import { useState } from "react";
import { useFavoritos } from "@/lib/favoritos/contexto";
import type { Producto } from "@/components/tienda/TarjetaProducto";

/**
 * Botón ♡/♥ para marcar o quitar un producto de la lista de deseos. Se coloca
 * sobre la tarjeta; como suele ir encima de un enlace, evita que el clic
 * navegue a la ficha (`preventDefault`/`stopPropagation`). Al marcar, el
 * corazón hace «pop» y estallan 6 mini corazones (Sección 3 §3, pieza 8); con
 * «reducir movimiento» solo cambia de color.
 */
export default function BotonFavorito({
  producto,
  className = "",
}: {
  producto: Producto;
  className?: string;
}) {
  const { esFavorito, alternar, cargado } = useFavoritos();
  const activo = cargado && esFavorito(producto.id);
  // Sube con cada «marcar»: la `key` remonta el corazón y repite la animación.
  const [estallido, setEstallido] = useState(0);
  const estalla = estallido > 0 && activo;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!activo) setEstallido((n) => n + 1);
        alternar(producto);
      }}
      aria-pressed={activo}
      aria-label={activo ? "Quitar de favoritos" : "Agregar a favoritos"}
      title={activo ? "Quitar de favoritos" : "Agregar a favoritos"}
      className={`inline-flex min-h-6 min-w-6 items-center justify-center text-[18px] leading-none text-rosa-vivo transition-transform hover:scale-110 ${className}`}
    >
      <span key={estallido} className={`relative inline-block${estalla ? " sk-pop" : ""}`}>
        {activo ? "♥" : "♡"}
        {estalla ? (
          <span aria-hidden className="sk-corazones sk-corazones--estalla">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span key={i} className="sk-corazon">
                ♥
              </span>
            ))}
          </span>
        ) : null}
      </span>
    </button>
  );
}

"use client";

import { useFavoritos } from "@/lib/favoritos/contexto";
import type { Producto } from "@/components/tienda/TarjetaProducto";

/**
 * Botón ♡/♥ para marcar o quitar un producto de la lista de deseos. Se coloca
 * sobre la tarjeta; como suele ir encima de un enlace, evita que el clic
 * navegue a la ficha (`preventDefault`/`stopPropagation`).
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

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        alternar(producto);
      }}
      aria-pressed={activo}
      aria-label={activo ? "Quitar de favoritos" : "Agregar a favoritos"}
      title={activo ? "Quitar de favoritos" : "Agregar a favoritos"}
      className={`inline-flex min-h-6 min-w-6 items-center justify-center text-[18px] leading-none text-rosa-vivo transition-transform hover:scale-110 ${className}`}
    >
      {activo ? "♥" : "♡"}
    </button>
  );
}

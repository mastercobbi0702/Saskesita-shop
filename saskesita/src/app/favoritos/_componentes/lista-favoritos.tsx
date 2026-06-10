"use client";

import Link from "next/link";
import { useFavoritos } from "@/lib/favoritos/contexto";
import TarjetaProducto from "@/components/tienda/TarjetaProducto";

/**
 * Lista los productos favoritos (leídos de localStorage vía el contexto).
 * Muestra un estado vacío amable cuando todavía no hay ninguno.
 */
export default function ListaFavoritos() {
  const { favoritos, cargado } = useFavoritos();

  if (!cargado) {
    return <p className="py-16 text-center text-gris">Cargando…</p>;
  }

  if (favoritos.length === 0) {
    return (
      <div className="rounded-[16px] border border-linea bg-white py-16 text-center">
        <p className="text-lg text-tinta">Aún no tienes favoritos 🎀</p>
        <p className="mt-2 text-sm text-gris">
          Toca el ♡ en cualquier producto para guardarlo aquí.
        </p>
        <Link
          href="/catalogo"
          className="mt-6 inline-block rounded-full bg-rosa-vivo px-6 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
        >
          Ver catálogo
        </Link>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
      {favoritos.map((producto) => (
        <TarjetaProducto key={producto.id} producto={producto} />
      ))}
    </div>
  );
}

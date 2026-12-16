"use client";

import { useFavoritos } from "@/lib/favoritos/contexto";
import TarjetaProducto from "@/components/tienda/TarjetaProducto";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import Boton from "@/components/ui/Boton";

/**
 * Lista los productos favoritos (leídos de localStorage vía el contexto).
 * Muestra un estado vacío amable cuando todavía no hay ninguno.
 */
export default function ListaFavoritos({ avisoPrivacidadActivo }: { avisoPrivacidadActivo: boolean }) {
  const { favoritos, cargado } = useFavoritos();

  if (!cargado) {
    return <p className="py-16 text-center text-gris">Cargando…</p>;
  }

  if (favoritos.length === 0) {
    return (
      <div className="rounded-[16px] border border-linea bg-white py-16 text-center">
        {/* «Se asoma» (Sección 3 §5): reserva su lugar y llega después de cargar (S20). */}
        <span className="relative mx-auto block h-[120px] w-[120px]">
          <MascotaTrasCarga momento="se_asoma" tamano={120} chispas={false} className="inset-0" />
        </span>
        <p className="mt-3 text-lg text-tinta">Aún no tienes favoritos</p>
        <p className="mt-2 text-sm text-gris">
          Toca el ♡ en cualquier producto para guardarlo aquí.
        </p>
        <Boton href="/catalogo" className="mt-6">
          Ver catálogo
        </Boton>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
      {favoritos.map((producto) => (
        <TarjetaProducto key={producto.id} producto={producto} avisoPrivacidadActivo={avisoPrivacidadActivo} />
      ))}
    </div>
  );
}

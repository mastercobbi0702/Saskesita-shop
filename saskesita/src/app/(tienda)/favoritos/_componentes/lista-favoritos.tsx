"use client";

import { useEffect, useRef, useState } from "react";
import { useFavoritos } from "@/lib/favoritos/contexto";
import { avisoFavoritosQuitados, fusionarFavoritos, MAX_IDS_FAVORITOS } from "@/lib/favoritos/refresco";
import { refrescarFavoritosAction } from "@/lib/datos/acciones-refresco";
import TarjetaProducto, { type Producto } from "@/components/tienda/TarjetaProducto";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import Boton from "@/components/ui/Boton";

/**
 * Si la BD no contesta en este tiempo, se muestra lo guardado (supabase-js no
 * tiene tiempo límite). Si la respuesta llega después, igual pone la lista al día.
 */
const ESPERA_MAX_MS = 8_000;

/** Las tarjetas de hoy de esos productos, de 100 en 100; null si alguna lectura falla. */
async function leerFrescos(ids: string[]): Promise<Producto[] | null> {
  const frescos: Producto[] = [];
  for (let i = 0; i < ids.length; i += MAX_IDS_FAVORITOS) {
    const r = await refrescarFavoritosAction(ids.slice(i, i + MAX_IDS_FAVORITOS));
    if (!r.ok) return null;
    frescos.push(...r.frescos);
  }
  return frescos;
}

/**
 * Lista los productos favoritos (leídos de localStorage vía el contexto).
 * B2 T12 · CAT-08/6: al abrirse se pone al día con la BD (precio, agotado,
 * foto, fecha) antes de mostrarse, y los que ya no están se quitan con un
 * aviso. Si la lectura falla o tarda más de `ESPERA_MAX_MS`, muestra lo
 * guardado: la ficha dice lo cierto. Solo se tocan los que se pidieron: uno que
 * entre mientras se lee (♡ en otra página) se queda como está.
 * Muestra un estado vacío amable cuando todavía no hay ninguno.
 */
export default function ListaFavoritos({ avisoPrivacidadActivo }: { avisoPrivacidadActivo: boolean }) {
  const { favoritos, cargado, sincronizar } = useFavoritos();
  const [terminado, setTerminado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  const yaCorrio = useRef(false);
  useEffect(() => {
    if (!cargado || yaCorrio.current) return;
    yaCorrio.current = true;
    const ids = favoritos.map((p) => p.id);
    if (ids.length === 0) return;
    // Sin limpieza al desmontar a propósito: `yaCorrio` impide repetir la lectura
    // y en modo estricto la limpieza borraría el único límite de tiempo.
    const limite = setTimeout(() => setTerminado(true), ESPERA_MAX_MS);
    void leerFrescos(ids)
      .then((frescos) => {
        if (frescos)
          setAviso(avisoFavoritosQuitados(sincronizar((actuales) => fusionarFavoritos(actuales, frescos, ids))));
      })
      .catch(() => {
        /* sin red o error del servidor: se muestra lo guardado */
      })
      .finally(() => {
        clearTimeout(limite);
        setTerminado(true);
      });
  }, [cargado, favoritos, sincronizar]);

  // Región viva (WCAG 4.1.3): la lista cambia sin que la clienta lo pida.
  const avisoLista = aviso && (
    <div
      role="status"
      className="mb-5 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave px-4 py-3 text-left text-[13.5px] text-[#5a4750]"
    >
      {aviso}
    </div>
  );

  // Hasta ponerse al día no se muestran precios viejos (una lista vacía no tiene nada que poner al día).
  if (!cargado || (!terminado && favoritos.length > 0)) {
    return <p className="py-16 text-center text-gris">Cargando…</p>;
  }

  if (favoritos.length === 0) {
    return (
      <>
        {avisoLista}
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
      </>
    );
  }

  return (
    <>
      {avisoLista}
      <div className="grid grid-cols-2 gap-[26px] md:grid-cols-4">
        {favoritos.map((producto) => (
          <TarjetaProducto key={producto.id} producto={producto} avisoPrivacidadActivo={avisoPrivacidadActivo} />
        ))}
      </div>
    </>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useCarrito } from "./contexto";
import { aplicarRefresco } from "./refresco";
import { refrescarCarritoAction } from "@/lib/datos/acciones-refresco";

/**
 * B2 T7 · A/H1 · Pone el carrito al día con la BD una vez, en cuanto se leyó
 * localStorage (/carrito y /checkout). `listo` es false mientras tanto: el
 * checkout no deja confirmar con precios viejos. Si el refresco falla, `listo`
 * pasa a true igual: la red es `crear_pedido` (PRECIO_CAMBIO, SIN_STOCK…).
 * `refrescar()` lo repite a mano (tras PRECIO_CAMBIO) y deja los avisos nuevos.
 */
export function useRefrescoCarrito(): {
  listo: boolean;
  avisos: string[];
  refrescar: () => Promise<void>;
} {
  const { articulos, cargado, sincronizar } = useCarrito();
  const [terminado, setTerminado] = useState(false);
  const [avisos, setAvisos] = useState<string[]>([]);
  // Los ids del carrito de AHORA, aunque `refrescar` se llame desde un cierre viejo.
  const ultimos = useRef(articulos);
  useEffect(() => {
    ultimos.current = articulos;
  }, [articulos]);

  const refrescar = useCallback(async () => {
    const ids = ultimos.current.map((a) => a.varianteId);
    if (ids.length === 0) return;
    try {
      const r = await refrescarCarritoAction(ids);
      if (r.ok) setAvisos(sincronizar((actuales) => aplicarRefresco(actuales, r.frescos)));
    } catch {
      /* sin red o error del servidor: crear_pedido sigue siendo la red */
    }
  }, [sincronizar]);

  const yaCorrio = useRef(false);
  useEffect(() => {
    if (!cargado || yaCorrio.current) return;
    yaCorrio.current = true;
    void refrescar().finally(() => setTerminado(true));
  }, [cargado, refrescar]);

  // Un carrito vacío no tiene nada que poner al día.
  const listo = cargado && (terminado || articulos.length === 0);
  return { listo, avisos, refrescar };
}

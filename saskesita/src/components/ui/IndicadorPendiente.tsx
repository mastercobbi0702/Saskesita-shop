"use client";

import { useLinkStatus } from "next/link";

/**
 * Punto que aparece mientras la navegación de su `<Link>` sigue pendiente
 * (Sección 6 §3.8, E7). Sirve donde no hay precarga: las tarjetas en el
 * celular e «Ir a pagar». No mueve el diseño: su caja de margen mide 0 px de
 * ancho (8 px de margen izquierdo + 6 px de punto − 14 px de margen derecho
 * negativo), así que cuelga a la derecha del texto sin alargar el subrayado
 * dorado de la tarjeta ni correr el texto centrado del botón. Si cambias una
 * de las tres medidas, cambia las otras (lo vigila la e2e). Sin bucle: el
 * parpadeo (2 pulsos de opacidad en 4 s, decisión 14) lo pone la regla
 * `[data-pendiente]` de globals.css (7b), solo con «movimiento permitido».
 * Va DENTRO de un `<Link>`: `useLinkStatus` lee el estado de ese enlace.
 */
export default function IndicadorPendiente() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      data-indicador-pendiente=""
      data-pendiente={pending ? "" : undefined}
      className={`ml-[8px] -mr-[14px] inline-block h-[6px] w-[6px] rounded-full bg-current align-middle transition-opacity duration-200 ${
        pending ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}

"use client";

import { useEffect, useState } from "react";
import { COOKIE_AVISO_ENLACE_NUEVO, RUTA_RECUPERAR } from "@/lib/acceso/aviso-enlace-nuevo";

/** El «Listo» de «¿Compartiste este enlace? Genera uno nuevo» (B7-bis T4). */
export const AVISO_ENLACE_NUEVO =
  "Listo: te enviamos un enlace nuevo al correo de tu pedido. Este enlace ya no funciona.";

/**
 * B7-ter T2 ([14]): el «Listo» de /pedido/recuperar sale solo con el aviso corto que deja
 * `rotarEnlaceAction` (la página lo lee), no con `?motivo=nuevo`, que cualquiera podía armar. Es de un
 * solo uso: al pintarse se borra, así que al recargar ya no sale. Se queda a la vista aunque la página
 * se vuelva a pintar sin el aviso (el estado guarda lo que llegó al montarse).
 */
export function AvisoEnlaceNuevo({ mostrar }: { mostrar: boolean }) {
  const [ver] = useState(mostrar);
  useEffect(() => {
    if (ver) document.cookie = `${COOKIE_AVISO_ENLACE_NUEVO}=; Max-Age=0; Path=${RUTA_RECUPERAR}; SameSite=Lax`;
  }, [ver]);
  if (!ver) return null;
  return (
    <p role="status" className="mt-3 text-[14px] text-tinta">
      {AVISO_ENLACE_NUEVO}
    </p>
  );
}

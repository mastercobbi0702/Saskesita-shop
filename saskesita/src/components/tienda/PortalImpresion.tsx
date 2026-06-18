"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Monta su contenido como hijo DIRECTO de <body> mediante un portal.
 *
 * Lo usa el ticket imprimible (`TicketCompra`) para no depender de ancestros
 * posicionados: al colgar del <body>, el CSS de `@media print` (globals.css)
 * puede ocultar el resto de `body > *` y mostrar solo el ticket, que además
 * fluye desde arriba y pagina bien.
 *
 * Se monta tras la hidratación (no en SSR, porque `document` no existe en el
 * servidor). La impresión la dispara el usuario con un clic ya hidratado, así
 * que el ticket siempre está presente cuando hace falta.
 */
export function PortalImpresion({ children }: { children: React.ReactNode }) {
  const [montado, setMontado] = useState(false);
  useEffect(() => setMontado(true), []);
  if (!montado) return null;
  return createPortal(children, document.body);
}

"use client";

import { Fragment } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Vuelve a montar a sus hijos en cada navegación (ruta o parámetros). El
 * encabezado vive en el layout (tienda) y ya no se desmonta al cambiar de
 * página: así el panel del buscador y el menú móvil se cierran solos, también
 * con «atrás», sin robar el foco. Al desmontarse, el menú libera
 * `body.style.overflow` en el cleanup de su efecto.
 *
 * Sin Suspense a propósito: todas las rutas son dinámicas (connection() en el
 * root layout) y useSearchParams no suspende en render dinámico.
 */
export default function ReiniciarAlNavegar({
  children,
}: {
  children: React.ReactNode;
}) {
  const ruta = usePathname();
  const parametros = useSearchParams();
  return (
    <Fragment key={`${ruta}?${parametros.toString()}`}>{children}</Fragment>
  );
}

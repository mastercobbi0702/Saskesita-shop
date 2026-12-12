"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Un enlace de la navegación del panel (etiqueta + destino + contador opcional). */
export type EnlacePanel = { etiqueta: string; href: string; contador?: number };

/**
 * Navegación del panel de administración con resaltado del item activo
 * (`aria-current="page"`) según la ruta actual. Mismo patrón que la nav de la
 * cuenta (`cuenta/_componentes/nav-lateral.tsx`).
 *
 * Es responsive: en escritorio (`md+`) se apila en columna dentro del sidebar;
 * en móvil (`<md`) se vuelve una barra horizontal con scroll, ya que la dueña
 * también usa el panel desde el teléfono.
 */
export function NavPanel({ enlaces }: { enlaces: EnlacePanel[] }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Secciones del panel"
      className="flex flex-row gap-1 overflow-x-auto px-3 py-2 md:flex-1 md:flex-col md:overflow-visible md:py-4"
    >
      {enlaces.map((enlace) => {
        // El Dashboard (/panel) solo se marca en la ruta exacta; el resto
        // también con sus subrutas (p. ej. /panel/pedidos/123).
        const activo =
          enlace.href === "/panel"
            ? pathname === "/panel"
            : pathname === enlace.href || pathname.startsWith(`${enlace.href}/`);
        return (
          <Link
            prefetch={false}
            key={enlace.href}
            href={enlace.href}
            aria-current={activo ? "page" : undefined}
            // El nombre accesible lleva el contador entero; un <span class="sr-only"> daría
            // «Comprobantes , 2 por revisar» (Chromium separa con espacio lo posicionado).
            aria-label={enlace.contador ? `${enlace.etiqueta}, ${enlace.contador} por revisar` : undefined}
            className={`whitespace-nowrap rounded-sm px-3 py-2 text-sm transition-colors ${
              activo ? "bg-rosa-suave font-medium text-tinta" : "text-gris hover:bg-rosa-suave hover:text-tinta"
            }`}
          >
            {enlace.etiqueta}
            {enlace.contador ? (
              <span aria-hidden="true" className="ml-2 rounded-full bg-rosa-vivo px-2 py-0.5 text-xs text-white">
                {enlace.contador}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

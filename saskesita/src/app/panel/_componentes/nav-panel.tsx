"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { esActivo, type EnlacePanel, type GrupoMenu } from "@/lib/panel/menu";

/**
 * Un enlace del menú. Con contador, el nombre accesible es
 * «Comprobantes, 3 por revisar» (3i): va en `aria-label` para que no dependa de
 * cómo el navegador junta los textos de un enlace flex.
 */
export function EnlaceMenu({
  enlace,
  activo,
  compacto = false,
  alElegir,
}: {
  enlace: EnlacePanel;
  activo: boolean;
  compacto?: boolean;
  alElegir?: () => void;
}) {
  const nombre = enlace.contador ? `${enlace.etiqueta}, ${enlace.contador} ${enlace.leyenda}` : enlace.etiqueta;
  return (
    <Link
      prefetch={false}
      href={enlace.href}
      aria-label={nombre}
      aria-current={activo ? "page" : undefined}
      onClick={alElegir}
      className={
        compacto
          ? `relative flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold ${
              activo ? "text-rosa-osc" : "text-gris"
            }`
          : `flex min-h-11 items-center gap-2 rounded-sm px-3 py-2 text-sm transition-colors ${
              activo ? "bg-rosa-suave font-medium text-tinta" : "text-gris hover:bg-rosa-suave hover:text-tinta"
            }`
      }
    >
      <span aria-hidden="true" className={compacto ? "text-lg leading-none" : "w-5 text-center"}>
        {enlace.icono}
      </span>
      <span>{enlace.etiqueta}</span>
      {enlace.contador ? (
        <span
          aria-hidden="true"
          className={
            compacto
              ? "absolute right-1 top-1 min-w-6 rounded-full bg-rosa-vivo px-1 py-0.5 text-center text-[10px] leading-none text-white"
              : "ml-auto rounded-full bg-rosa-vivo px-2 py-0.5 text-xs text-white"
          }
        >
          {enlace.contador}
        </span>
      ) : null}
    </Link>
  );
}

/** Menú de la computadora (spec panel-hoy §2): «Hoy» arriba y 4 grupos plegables. */
export function NavPanel({ grupos }: { grupos: GrupoMenu[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Secciones del panel" className="flex-1 px-3 py-4">
      {grupos.map((g) =>
        g.titulo === "Hoy" ? (
          <ul key={g.titulo} className="mb-2">
            {g.enlaces.map((e) => (
              <li key={e.href}>
                <EnlaceMenu enlace={e} activo={esActivo(e.href, pathname)} />
              </li>
            ))}
          </ul>
        ) : (
          <details key={g.titulo} open className="mb-2">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-[11px] font-bold uppercase tracking-wider text-dorado-osc">
              {g.titulo}
            </summary>
            <ul>
              {g.enlaces.map((e) => (
                <li key={e.href}>
                  <EnlaceMenu enlace={e} activo={esActivo(e.href, pathname)} />
                </li>
              ))}
            </ul>
          </details>
        ),
      )}
    </nav>
  );
}

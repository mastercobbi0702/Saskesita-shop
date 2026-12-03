"use client";

import { useRef } from "react";
import { usePathname } from "next/navigation";
import { esActivo, type EnlacePanel, type GrupoMenu } from "@/lib/panel/menu";
import { EnlaceMenu } from "./nav-panel";

const COLUMNAS = ["", "grid-cols-1", "grid-cols-2", "grid-cols-3", "grid-cols-4", "grid-cols-5"];

/**
 * Celular (spec panel-hoy §2): barra fija abajo con hasta 5 botones de 44 px,
 * sobre la zona segura del iPhone, y «Más» con el resto en un `<dialog>` modal:
 * el fondo queda inerte, Escape lo cierra y el foco regresa a «Más».
 */
export function BarraInferior({ barra, mas }: { barra: EnlacePanel[]; mas: GrupoMenu[] }) {
  const pathname = usePathname();
  const cajon = useRef<HTMLDialogElement>(null);
  const botonMas = useRef<HTMLButtonElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);
  const hayMas = mas.length > 0;

  function abrir() {
    cajon.current?.showModal();
    cerrar.current?.focus();
  }

  return (
    <>
      <nav
        aria-label="Barra del panel"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-linea bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <ul className={`grid ${COLUMNAS[barra.length + (hayMas ? 1 : 0)]}`}>
          {barra.map((e) => (
            <li key={e.href}>
              <EnlaceMenu enlace={e} activo={esActivo(e.href, pathname)} compacto />
            </li>
          ))}
          {hayMas ? (
            <li>
              <button
                ref={botonMas}
                type="button"
                aria-haspopup="dialog"
                onClick={abrir}
                className="flex min-h-11 w-full min-w-11 flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-semibold text-gris"
              >
                <span aria-hidden="true" className="text-lg leading-none">
                  ☰
                </span>
                <span>Más</span>
              </button>
            </li>
          ) : null}
        </ul>
      </nav>

      {hayMas ? (
        <dialog
          ref={cajon}
          aria-modal="true"
          aria-labelledby="mas-titulo"
          onClose={() => botonMas.current?.focus()}
          className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85vh] w-full max-w-none overflow-y-auto rounded-t-2xl border-t border-linea bg-white p-0 pb-[env(safe-area-inset-bottom)] text-tinta backdrop:bg-tinta/40 md:hidden"
        >
          <div className="flex items-center justify-between border-b border-linea px-5 py-2">
            <h2 id="mas-titulo" className="font-serif text-lg">
              Más secciones
            </h2>
            <button
              ref={cerrar}
              type="button"
              onClick={() => cajon.current?.close()}
              className="min-h-11 min-w-11 rounded-full px-3 text-sm text-gris"
            >
              Cerrar
            </button>
          </div>
          {mas.map((g) => (
            <section key={g.titulo} aria-labelledby={`mas-${g.titulo}`} className="px-3 py-2">
              <h3
                id={`mas-${g.titulo}`}
                className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-dorado-osc"
              >
                {g.titulo}
              </h3>
              <ul>
                {g.enlaces.map((e) => (
                  <li key={e.href}>
                    <EnlaceMenu enlace={e} activo={esActivo(e.href, pathname)} alElegir={() => cajon.current?.close()} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </dialog>
      ) : null}
    </>
  );
}

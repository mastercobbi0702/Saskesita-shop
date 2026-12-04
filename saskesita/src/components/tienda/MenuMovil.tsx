"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { CategoriaRow } from "@/lib/datos/catalogo";
import IconoCategoria from "@/components/tienda/IconoCategoria";

/** Clase de cada enlace del panel (ícono + texto, con hover rosa suave). */
const ENLACE_MENU =
  "flex items-center gap-3 rounded-[8px] px-3 py-[10px] text-[15px] text-tinta transition-colors duration-200 hover:bg-rosa-suave hover:text-rosa-osc";
const ICONO_MENU = "h-5 w-5 shrink-0 text-rosa-vivo";

/** Kicker de sección dentro del panel (dorado oscuro: pasa AA sobre crema). */
const KICKER_MENU =
  "px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-dorado-osc";

/**
 * Menú hamburguesa del header para MÓVIL (Client Component).
 *
 * En `<md` el header oculta la barra de categorías de escritorio; este botón
 * abre un panel lateral (drawer) con Catálogo, las categorías reales (que el
 * Header, Server Component, le pasa como props), Preventas y los accesos a
 * Favoritos / Mi cuenta / Ayuda. En `md+` no se renderiza visualmente
 * (`md:hidden`), así que el DOM de escritorio que asertan los specs de
 * navegación queda intacto.
 *
 * Accesibilidad: panel con `role="dialog"` + `aria-modal`, foco al botón de
 * cerrar al abrir (y de regreso a la hamburguesa al cerrar), cierre con
 * Escape / ✕ / fondo / clic en un enlace, y bloqueo del scroll del body
 * mientras está abierto.
 */
export default function MenuMovil({
  categorias,
}: {
  categorias: CategoriaRow[];
}) {
  const [abierto, setAbierto] = useState(false);
  const botonAbrirRef = useRef<HTMLButtonElement>(null);
  const botonCerrarRef = useRef<HTMLButtonElement>(null);

  /** Cierra el panel y devuelve el foco a la hamburguesa (WCAG 2.4.3). */
  const cerrar = useCallback(() => {
    setAbierto(false);
    botonAbrirRef.current?.focus();
  }, []);

  // Mientras el panel está abierto: foco al botón de cerrar, scroll del body
  // bloqueado y cierre con Escape. Todo se revierte al cerrar/desmontar.
  useEffect(() => {
    if (!abierto) return;
    // El drawer transiciona `visibility`: mientras el botón siga invisible el
    // focus() se pierde sin efecto. Reintenta cada frame hasta que el foco
    // prenda (llega en 1-2 frames; el bucle muere al cerrar por el cleanup).
    let cuadro = requestAnimationFrame(function enfocar() {
      const boton = botonCerrarRef.current;
      if (boton) {
        boton.focus();
        if (document.activeElement === boton) return;
      }
      cuadro = requestAnimationFrame(enfocar);
    });

    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const alTeclear = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") cerrar();
    };
    document.addEventListener("keydown", alTeclear);

    return () => {
      cancelAnimationFrame(cuadro);
      document.body.style.overflow = overflowPrevio;
      document.removeEventListener("keydown", alTeclear);
    };
  }, [abierto, cerrar]);

  return (
    <div className="md:hidden">
      {/* ── Botón hamburguesa (solo móvil) ── */}
      <button
        ref={botonAbrirRef}
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Abrir menú"
        aria-haspopup="dialog"
        /* `aria-expanded` SOLO cuando está abierto: buscador.publico.spec.ts
           localiza la lupa del buscador como el ÚNICO `button[aria-expanded]`
           del header; un "false" permanente aquí rompería ese selector por
           strict mode. Con `aria-haspopup="dialog"` el botón sigue anunciando
           que abre un diálogo. */
        aria-expanded={abierto ? true : undefined}
        className="inline-flex min-h-6 min-w-6 items-center justify-center text-tinta transition-colors hover:text-dorado"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          className="h-[22px] w-[22px]"
          aria-hidden
        >
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      </button>

      {/* ── Fondo oscurecido (cierra al tocarlo) ── */}
      <div
        aria-hidden="true"
        onClick={cerrar}
        className={`fixed inset-0 z-40 bg-tinta/45 transition-opacity duration-300 ${
          abierto ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      />

      {/* ── Panel lateral ──
          Siempre en el DOM para poder animar apertura Y cierre; cerrado queda
          `invisible` (visibility:hidden), fuera del árbol de accesibilidad. La
          transición de `visibility` retrasa el ocultado hasta terminar el
          deslizamiento. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Menú"
        className={`fixed inset-y-0 right-0 z-50 flex w-[min(84vw,330px)] flex-col overflow-y-auto border-l border-linea bg-crema shadow-[-12px_0_32px_rgba(58,47,51,0.16)] transition-[transform,visibility] duration-300 ease-out ${
          abierto ? "visible translate-x-0" : "invisible translate-x-full"
        }`}
      >
        {/* Encabezado del panel */}
        <div className="flex items-center justify-between border-b border-linea px-5 py-4">
          <p className="font-serif text-[15px] font-semibold text-rosa-osc">
            Menú <span aria-hidden="true">✿</span>
          </p>
          <button
            ref={botonCerrarRef}
            type="button"
            onClick={cerrar}
            aria-label="Cerrar menú"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-linea bg-white text-[14px] leading-none text-gris transition-colors hover:border-rosa-palo hover:text-rosa-osc"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </div>

        <nav aria-label="Menú principal" className="flex-1 px-3 py-4">
          {/* Explorar: mismos destinos que la barra de categorías de escritorio */}
          <p className={KICKER_MENU}>Explorar</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            <li>
              <Link href="/catalogo" onClick={cerrar} className={ENLACE_MENU}>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={ICONO_MENU}
                  aria-hidden
                >
                  <rect x="4" y="4" width="6" height="6" rx="1.2" />
                  <rect x="14" y="4" width="6" height="6" rx="1.2" />
                  <rect x="4" y="14" width="6" height="6" rx="1.2" />
                  <rect x="14" y="14" width="6" height="6" rx="1.2" />
                </svg>
                Catálogo
              </Link>
            </li>
            {categorias.map((categoria) => (
              <li key={categoria.id}>
                <Link
                  href={`/catalogo?categoria=${categoria.slug}`}
                  onClick={cerrar}
                  className={ENLACE_MENU}
                >
                  <IconoCategoria
                    slug={categoria.slug}
                    className={ICONO_MENU}
                  />
                  {categoria.nombre}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/catalogo?preventa=1"
                onClick={cerrar}
                className={ENLACE_MENU}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={ICONO_MENU}
                  aria-hidden
                >
                  <path d="M12 3.2l1.9 4.9 4.9 1.9-4.9 1.9L12 16.8l-1.9-4.9L5.2 10l4.9-1.9z" />
                </svg>
                Preventas
              </Link>
            </li>
          </ul>

          {/* Tu cuenta: accesos rápidos */}
          <p className={`${KICKER_MENU} mt-6 border-t border-linea pt-5`}>
            Tu cuenta
          </p>
          <ul className="mt-1 flex flex-col gap-0.5">
            <li>
              <Link
                prefetch={false}
                href="/favoritos"
                onClick={cerrar}
                className={ENLACE_MENU}
              >
                {/* Sin slug, IconoCategoria dibuja el corazón por defecto. */}
                <IconoCategoria className={ICONO_MENU} />
                Favoritos
              </Link>
            </li>
            <li>
              <Link
                prefetch={false}
                href="/cuenta"
                onClick={cerrar}
                className={ENLACE_MENU}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={ICONO_MENU}
                  aria-hidden
                >
                  <circle cx="12" cy="8" r="3.2" />
                  <path d="M5.5 19.5c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5" />
                </svg>
                Mi cuenta
              </Link>
            </li>
            <li>
              <Link
                prefetch={false}
                href="/ayuda"
                onClick={cerrar}
                className={ENLACE_MENU}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={ICONO_MENU}
                  aria-hidden
                >
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M9.8 9.5a2.3 2.3 0 1 1 3.4 2c-.8.5-1.2 1-1.2 2" />
                  <circle
                    cx="12"
                    cy="16.6"
                    r=".8"
                    fill="currentColor"
                    stroke="none"
                  />
                </svg>
                Ayuda
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </div>
  );
}

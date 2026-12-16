"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Icono from "@/components/ui/Icono";

/**
 * Buscador del header (Client Component). Es un formulario GET real a
 * `/catalogo` con el campo `q`: sin JavaScript funciona en escritorio. Con JS
 * navega con el router (sin recargar) y omite la `q` vacía.
 *
 * En `/catalogo` el campo muestra lo que se buscó. `ReiniciarAlNavegar` lo
 * vuelve a montar en cada navegación: así el valor se actualiza y el panel
 * móvil se cierra solo.
 *
 * En escritorio (`md+`) el campo va en línea; en móvil (`<md`) una lupa
 * despliega un panel con el campo (la lupa necesita JS, igual que el menú).
 */
export default function BuscadorHeader() {
  const router = useRouter();
  const ruta = usePathname();
  const parametros = useSearchParams();
  const consultaActual =
    ruta === "/catalogo" ? (parametros.get("q") ?? "") : "";
  const [abiertoMovil, setAbiertoMovil] = useState(false);
  const inputMovilRef = useRef<HTMLInputElement>(null);

  // Al abrir el panel móvil, enfoca el campo para escribir de inmediato.
  useEffect(() => {
    if (abiertoMovil) inputMovilRef.current?.focus();
  }, [abiertoMovil]);

  function manejarEnvio(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const consulta = String(
      new FormData(evento.currentTarget).get("q") ?? "",
    ).trim();
    setAbiertoMovil(false);
    // Si no hay texto, llevamos al catálogo completo.
    router.push(
      consulta ? `/catalogo?q=${encodeURIComponent(consulta)}` : "/catalogo",
    );
  }

  return (
    <>
      {/* ── Escritorio: campo en línea (md+) ── */}
      <form
        action="/catalogo"
        method="get"
        onSubmit={manejarEnvio}
        role="search"
        className="hidden flex-1 items-center gap-2 rounded-[2px] border border-linea bg-white px-[14px] py-[10px] text-gris md:flex"
      >
        <input
          type="text"
          name="q"
          defaultValue={consultaActual}
          maxLength={80}
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Buscar figuras, peluches, blind box…"
          className="flex-1 border-0 bg-transparent font-sans text-sm text-tinta outline-none placeholder:text-gris"
          aria-label="Buscar productos"
        />
        <button
          type="submit"
          aria-label="Buscar"
          className="leading-none transition-opacity hover:opacity-70"
        >
          <Icono nombre="lupa" />
        </button>
      </form>

      {/* ── Móvil: lupa que despliega el campo (<md) ── */}
      <div className="relative ml-auto flex md:hidden">
        <button
          type="button"
          onClick={() => setAbiertoMovil((v) => !v)}
          aria-label="Buscar"
          aria-expanded={abiertoMovil}
          className="text-[19px] leading-none text-tinta transition-colors hover:text-dorado"
        >
          <Icono nombre="lupa" />
        </button>

        {abiertoMovil ? (
          <form
            action="/catalogo"
            method="get"
            onSubmit={manejarEnvio}
            role="search"
            className="absolute right-0 top-[calc(100%+10px)] z-20 flex w-[min(78vw,320px)] items-center gap-2 rounded-[6px] border border-linea bg-white px-[14px] py-[10px] text-gris shadow-[0_8px_24px_rgba(58,47,51,0.12)]"
          >
            <input
              ref={inputMovilRef}
              type="text"
              name="q"
              defaultValue={consultaActual}
              maxLength={80}
              enterKeyHint="search"
              autoComplete="off"
              placeholder="Buscar figuras, peluches…"
              className="flex-1 border-0 bg-transparent font-sans text-sm text-tinta outline-none placeholder:text-gris"
              aria-label="Buscar productos"
            />
            <button
              type="submit"
              aria-label="Buscar"
              className="leading-none transition-opacity hover:opacity-70"
            >
              <Icono nombre="lupa" />
            </button>
          </form>
        ) : null}
      </div>
    </>
  );
}

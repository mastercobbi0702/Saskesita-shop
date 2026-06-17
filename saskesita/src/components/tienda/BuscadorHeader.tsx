"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Buscador del header (Client Component): al enviar el formulario navega a
 * `/catalogo?q=<texto>` para que el catálogo filtre por nombre de producto.
 * Conserva el estilo visual del buscador original del header.
 *
 * En escritorio (`md+`) se muestra el campo en línea, como en la maqueta.
 * En móvil (`<md`) se muestra un icono de lupa que despliega un panel con el
 * campo de búsqueda, para que también se pueda buscar desde el teléfono.
 */
export default function BuscadorHeader() {
  const router = useRouter();
  const [texto, setTexto] = useState("");
  const [abiertoMovil, setAbiertoMovil] = useState(false);
  const inputMovilRef = useRef<HTMLInputElement>(null);

  // Al abrir el panel móvil, enfoca el campo para escribir de inmediato.
  useEffect(() => {
    if (abiertoMovil) inputMovilRef.current?.focus();
  }, [abiertoMovil]);

  function manejarEnvio(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const consulta = texto.trim();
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
        onSubmit={manejarEnvio}
        role="search"
        className="hidden flex-1 items-center gap-2 rounded-[2px] border border-linea bg-white px-[14px] py-[10px] text-gris md:flex"
      >
        <input
          type="text"
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          placeholder="Buscar figuras, peluches, blind box…"
          className="flex-1 border-0 bg-transparent font-sans text-sm text-tinta outline-none placeholder:text-gris"
          aria-label="Buscar productos"
        />
        <button
          type="submit"
          aria-label="Buscar"
          className="leading-none transition-opacity hover:opacity-70"
        >
          <span aria-hidden="true">🔍</span>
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
          <span aria-hidden="true">🔍</span>
        </button>

        {abiertoMovil ? (
          <form
            onSubmit={manejarEnvio}
            role="search"
            className="absolute right-0 top-[calc(100%+10px)] z-20 flex w-[min(78vw,320px)] items-center gap-2 rounded-[6px] border border-linea bg-white px-[14px] py-[10px] text-gris shadow-[0_8px_24px_rgba(58,47,51,0.12)]"
          >
            <input
              ref={inputMovilRef}
              type="text"
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              placeholder="Buscar figuras, peluches…"
              className="flex-1 border-0 bg-transparent font-sans text-sm text-tinta outline-none placeholder:text-gris"
              aria-label="Buscar productos"
            />
            <button
              type="submit"
              aria-label="Buscar"
              className="leading-none transition-opacity hover:opacity-70"
            >
              <span aria-hidden="true">🔍</span>
            </button>
          </form>
        ) : null}
      </div>
    </>
  );
}

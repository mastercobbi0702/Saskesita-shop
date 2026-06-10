"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Buscador del header (Client Component): al enviar el formulario navega a
 * `/catalogo?q=<texto>` para que el catálogo filtre por nombre de producto.
 * Conserva el estilo visual del buscador original del header.
 */
export default function BuscadorHeader() {
  const router = useRouter();
  const [texto, setTexto] = useState("");

  function manejarEnvio(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const consulta = texto.trim();
    // Si no hay texto, llevamos al catálogo completo.
    router.push(consulta ? `/catalogo?q=${encodeURIComponent(consulta)}` : "/catalogo");
  }

  return (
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
        🔍
      </button>
    </form>
  );
}

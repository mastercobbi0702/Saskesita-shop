import Link from "next/link";
import Boton from "@/components/ui/Boton";

/**
 * 404 de una ruta que no existe. Ligero a propósito (Sección 6 · E5): el árbol
 * del not-found raíz viaja serializado en cada página, así que no trae Header
 * ni Footer (que leen datos). Lleva su propio `<main id="contenido">` (destino
 * del skip-link) y un buscador que funciona sin JavaScript. El 404 amable de
 * la tienda vive en (tienda)/not-found.tsx.
 */
export default function NotFound() {
  return (
    <main
      id="contenido"
      tabIndex={-1}
      className="flex flex-1 items-center justify-center bg-fondo px-7 py-24"
    >
      <div className="max-w-[460px] text-center">
        <Link href="/" aria-label="Saskesita · Inicio" className="inline-block">
          {/* <img> y no next/image: su cliente iría en un chunk raíz que cargan todas las rutas */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt=""
            width={54}
            height={54}
            className="mx-auto h-[54px] w-auto"
          />
        </Link>
        <p className="mt-6 font-serif text-[15px] uppercase tracking-[0.18em] text-rosa-vivo">
          Error 404
        </p>
        <h1 className="mb-6 mt-2 font-serif text-[30px] font-semibold text-tinta">
          No encontramos esta página
        </h1>
        <form
          action="/catalogo"
          method="get"
          role="search"
          className="mb-8 flex items-center gap-2 rounded-[2px] border border-linea bg-white px-[14px] py-[10px] text-gris"
        >
          <input
            type="text"
            name="q"
            maxLength={80}
            enterKeyHint="search"
            autoComplete="off"
            placeholder="Buscar figuras, peluches, blind box…"
            aria-label="Buscar productos"
            className="flex-1 border-0 bg-transparent font-sans text-sm text-tinta outline-none placeholder:text-gris"
          />
          <button
            type="submit"
            className="text-[13px] font-semibold uppercase tracking-[0.08em] text-rosa-vivo"
          >
            Buscar
          </button>
        </form>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Boton href="/" variante="solido">
            Volver al inicio
          </Boton>
          <Boton href="/catalogo" variante="contorno">
            Ver el catálogo
          </Boton>
        </div>
      </div>
    </main>
  );
}

import Link from "next/link";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";

/**
 * Página 404 de la tienda (Server Component). Mensaje amable con un guiño
 * kawaii y un botón pill para volver al inicio, manteniendo Header y Footer.
 */
export default function NotFound() {
  return (
    <>
      <Header />
      <main className="flex flex-1 items-center justify-center bg-fondo px-7 py-24">
        <div className="max-w-[460px] text-center">
          <div className="mb-4 text-[72px] leading-none" aria-hidden>
            🎀
          </div>
          <p className="font-serif text-[15px] uppercase tracking-[0.18em] text-rosa-vivo">
            Error 404
          </p>
          <h1 className="mb-4 mt-2 font-serif text-[30px] font-semibold text-tinta">
            No encontramos esta página
          </h1>
          <p className="mb-8 text-[15px] leading-relaxed text-gris">
            Puede que el enlace haya cambiado o que el producto ya no esté
            disponible. ¡Pero seguro encuentras algo lindo en el catálogo!
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/"
              className="rounded-full border border-rosa-vivo bg-rosa-vivo px-6 py-3 text-[13.5px] font-semibold uppercase tracking-[0.08em] text-white hover:opacity-90"
            >
              Volver al inicio
            </Link>
            <Link
              href="/catalogo"
              className="rounded-full border border-rosa-vivo px-6 py-3 text-[13.5px] font-semibold uppercase tracking-[0.08em] text-rosa-vivo hover:opacity-90"
            >
              Ver el catálogo
            </Link>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

import Image from "next/image";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import Boton from "@/components/ui/Boton";
import { stickerPorClave } from "@/lib/stickers";

/**
 * Página 404 de la tienda (Server Component). Mensaje amable con un sticker de
 * la mascota y botones pill para volver, manteniendo Header y Footer.
 */
export default function NotFound() {
  return (
    <>
      <Header />
      <main id="contenido" tabIndex={-1} className="flex flex-1 items-center justify-center bg-fondo px-7 py-24">
        <div className="max-w-[460px] text-center">
          {/* Mascota Saskesita en vez del lazo: momento de "respiro" tierno. */}
          <Image
            src={stickerPorClave("404")}
            alt=""
            aria-hidden
            width={120}
            height={120}
            className="mx-auto mb-4 h-[120px] w-[120px] object-contain drop-shadow-[0_4px_10px_rgba(228,132,168,0.30)]"
          />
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
            <Boton href="/" variante="solido">
              Volver al inicio
            </Boton>
            <Boton href="/catalogo" variante="contorno">
              Ver el catálogo
            </Boton>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}

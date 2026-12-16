import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import Boton from "@/components/ui/Boton";

/**
 * 404 amable de la tienda (p. ej. una ficha que no existe). Vive dentro del
 * layout (tienda): conserva el encabezado y el pie, y el `<main>` lo pone el
 * layout. Responde 404 real porque la ficha llama a notFound() antes de
 * transmitir nada (Sección 6 · E5/E6).
 */
export default function NotFoundTienda() {
  return (
    <div className="flex flex-1 items-center justify-center bg-fondo px-7 py-24">
      <div className="max-w-[460px] text-center">
        {/* «Triste» (Sección 3 §5): el mensaje va en el título. */}
        <span className="relative mx-auto mb-4 block h-[120px] w-[120px]">
          <MascotaTrasCarga momento="triste" tamano={120} chispas={false} className="inset-0" />
        </span>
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
    </div>
  );
}

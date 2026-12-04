import { Esqueleto, EsqueletoRejilla } from "@/components/ui/Esqueleto";

/**
 * Esqueleto del catálogo: el único esqueleto de ruta de la tienda (Sección 6 ·
 * E5). Mismo contenedor y rejilla que la página para que no salte (CLS). El
 * encabezado sigue visible porque vive en el layout (tienda).
 */
export default function CargandoCatalogo() {
  return (
    <div className="mx-auto max-w-[1180px] px-7 py-10" data-esqueleto>
      <div
        role="status"
        className="grid grid-cols-1 gap-10 md:grid-cols-[230px_1fr]"
      >
        <span className="sr-only">Cargando productos…</span>
        <div aria-hidden className="hidden space-y-3 md:block">
          {Array.from({ length: 6 }, (_, i) => (
            <Esqueleto key={i} className="h-5 w-[70%]" />
          ))}
        </div>
        <EsqueletoRejilla cantidad={6} />
      </div>
    </div>
  );
}

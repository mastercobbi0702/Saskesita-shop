import { Esqueleto, EsqueletoRejilla } from "@/components/ui/Esqueleto";

/**
 * Esqueleto del catálogo: el único esqueleto de ruta de la tienda (Sección 6 ·
 * E5). Mismo contenedor, mismos márgenes y la misma cabecera que la página
 * (migas, <h1>, pestañas, «Filtros» y «Ordenar» en el celular, estado y
 * rejilla) para que al entrar no salte (CLS). Las alturas siguen a la página:
 * texto con interlínea de 1.5 y áreas táctiles de 44 px. El encabezado sigue
 * visible porque vive en el layout (tienda).
 */
export default function CargandoCatalogo() {
  return (
    <div className="mx-auto max-w-[1180px] px-7 py-6 md:py-10" data-esqueleto>
      <div role="status">
        <span className="sr-only">Cargando productos…</span>
        {/* Migas (12.5 px) y <h1> (28 px; 30 px en escritorio) */}
        <Esqueleto className="mb-3 h-[19px] w-40" />
        <Esqueleto className="mb-4 h-[42px] w-2/3 max-w-[320px] md:h-[45px]" />
        {/* Pestañas: tres áreas de 44 px */}
        <div aria-hidden className="mb-4 flex gap-2">
          {Array.from({ length: 3 }, (_, i) => (
            <Esqueleto key={i} className="h-[44px] flex-1 md:w-[120px] md:flex-none" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[230px_1fr] md:gap-10">
          <div aria-hidden className="hidden space-y-3 md:block">
            {Array.from({ length: 6 }, (_, i) => (
              <Esqueleto key={i} className="h-5 w-[70%]" />
            ))}
          </div>
          <div>
            {/* Celular: «Filtros» y «Ordenar» (44 px) */}
            <div aria-hidden className="mb-3 flex gap-2 md:hidden">
              <Esqueleto className="h-[44px] grow basis-[40%]" />
              <Esqueleto className="h-[44px] grow basis-[40%]" />
            </div>
            {/* Región de estado («N productos») */}
            <Esqueleto className="mb-1 h-5 w-32" />
            <EsqueletoRejilla cantidad={6} />
          </div>
        </div>
      </div>
    </div>
  );
}

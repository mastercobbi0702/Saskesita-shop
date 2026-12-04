/**
 * Bloques de carga. Solo animan opacidad y solo con «movimiento permitido»
 * (presupuesto de animación: transform u opacity). La Sección 3 les dará el
 * brillo definitivo hecho con transform.
 */
export function Esqueleto({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`rounded-[8px] bg-linea/60 motion-safe:animate-pulse ${className}`}
    />
  );
}

/** Rejilla de tarjetas de carga, con el marco y alto de `TarjetaProducto`. */
export function EsqueletoRejilla({ cantidad }: { cantidad: number }) {
  return (
    <div aria-hidden className="grid grid-cols-2 gap-[26px] lg:grid-cols-3">
      {Array.from({ length: cantidad }, (_, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-[12px] border border-linea bg-white"
        >
          <div className="aspect-square bg-linea/40 motion-safe:animate-pulse" />
          <div className="space-y-3 px-5 pb-6 pt-5">
            <Esqueleto className="mx-auto h-3 w-1/3" />
            <Esqueleto className="mx-auto h-5 w-3/4" />
            <Esqueleto className="mx-auto h-4 w-1/4" />
            <Esqueleto className="mx-auto h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

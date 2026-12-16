/** Bloques de carga con brillo (Sección 3 §3, pieza 11): el brillo se mueve con transform y solo con «movimiento permitido»; con reducir movimiento queda gris fijo. */
export function Esqueleto({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`sk-brillo rounded-[8px] ${className}`}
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
          <div className="sk-brillo aspect-square" />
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

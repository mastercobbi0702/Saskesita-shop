import TarjetaProducto, { type Producto } from "@/components/tienda/TarjetaProducto";
import type { AtributoFicha } from "@/types/database";

/**
 * «Así se verá en la tienda» (spec panel-hoy §6): la tarjeta del catálogo y las
 * especificaciones de la ficha con lo que lleva el formulario. La tarjeta va
 * `inert`: es una muestra, no se abre ni se marca como favorita.
 */
export function VistaPreviaProducto({
  producto,
  especificaciones,
}: {
  producto: Producto;
  especificaciones: AtributoFicha[];
}) {
  return (
    <section aria-labelledby="vista-previa-titulo" className="mb-5 rounded-md border border-linea bg-white p-6">
      <h2 id="vista-previa-titulo" className="font-serif text-lg text-tinta">
        Así se verá en la tienda
      </h2>
      <div className="mt-4 grid gap-6 sm:grid-cols-3">
        <div inert className="max-w-[240px]">
          <TarjetaProducto producto={producto} sizes="240px" />
        </div>
        <div className="sm:col-span-2">
          <h3 className="mb-2 text-xs uppercase tracking-wider text-gris">Especificaciones</h3>
          {especificaciones.length > 0 ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              {especificaciones.map((e, i) => (
                <div key={i} className="contents">
                  <dt className="text-gris">{e.etiqueta}</dt>
                  <dd className="text-tinta">{e.valor}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-sm text-gris">Sin especificaciones todavía: la ficha no mostrará esa sección.</p>
          )}
        </div>
      </div>
    </section>
  );
}

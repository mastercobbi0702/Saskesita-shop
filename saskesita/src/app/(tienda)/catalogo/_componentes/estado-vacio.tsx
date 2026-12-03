import Link from "next/link";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import {
  conDimension,
  FILTROS_VACIOS,
  serializarFiltros,
  type Filtros,
} from "@/lib/catalogo/filtros";
import type { ResultadoCatalogo } from "@/lib/catalogo/resultado";

const BOTON =
  "inline-flex min-h-[44px] items-center rounded-full border border-linea px-5 text-[14px] font-semibold text-tinta transition-colors hover:border-dorado";

/** Estados vacíos del catálogo (Sección 6 §2.3). Nunca muestran tarjetas. */
export default function EstadoVacio({
  f,
  resultado,
  enTodo,
}: {
  f: Filtros;
  resultado: ResultadoCatalogo;
  enTodo: number;
}) {
  if (!f.q) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        {/* «Se asoma» (Sección 3 §5): una caja de su tamaño reserva el lugar (sin CLS) y la mascota llega después de `load` (S20). */}
        <span className="relative mb-4 block h-24 w-24">
          <MascotaTrasCarga momento="se_asoma" tamano={96} chispas={false} className="inset-0" />
        </span>
        <p className="text-gris">No hay productos que coincidan con estos filtros.</p>
      </div>
    );
  }

  const buscado = f.exacto ? `"${f.q}"` : f.q;
  return (
    <div className="flex flex-col items-center py-12 text-center">
      <span className="relative mb-4 block h-24 w-24">
        <MascotaTrasCarga momento="leyendo" tamano={96} chispas={false} className="inset-0" />
      </span>
      <p className="mb-4 font-serif text-[20px] text-tinta">
        No encontramos productos para «{buscado}».
      </p>

      {enTodo > 0 && (
        <p className="mb-4">
          <Link
            href={serializarFiltros(FILTROS_VACIOS, { q: f.q, exacto: f.exacto })}
            className="font-semibold text-rosa-osc underline"
          >
            Buscar «{f.q}» en todo el catálogo ({enTodo})
          </Link>
        </p>
      )}

      {resultado.sugerencias.length > 0 && (
        <nav aria-label="Sugerencias" className="mb-6">
          <p className="mb-2 text-[14px] text-gris">¿Buscabas…?</p>
          <ul className="flex flex-wrap justify-center gap-2">
            {resultado.sugerencias.map((s) => (
              <li key={`${s.tipo}-${s.slug}`}>
                <Link
                  prefetch={false}
                  href={serializarFiltros(FILTROS_VACIOS, conDimension(s.tipo, s.slug))}
                  className="inline-flex min-h-[32px] items-center rounded-full bg-rosa-suave px-3 text-[13px] font-semibold text-rosa-osc"
                >
                  {s.nombre}
                  <span className="ml-1 font-normal text-tinta">({s.n})</span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <p className="mb-5 text-[14px] text-gris">¿Probamos otra palabra? Prueba con menos palabras.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <Link href="/catalogo" className={BOTON}>
          Ver todo el catálogo
        </Link>
        <Link href="/catalogo?preventa=1" className={BOTON}>
          Ver preventas
        </Link>
      </div>
    </div>
  );
}

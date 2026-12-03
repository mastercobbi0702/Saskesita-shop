import Image from "next/image";
import Link from "next/link";
import { STICKERS } from "@/lib/stickers";
import {
  conDimension,
  FILTROS_VACIOS,
  serializarFiltros,
  type Filtros,
} from "@/lib/catalogo/filtros";
import type { ResultadoCatalogo } from "@/lib/catalogo/resultado";

/**
 * Mascotas del mapa de poses (Sección 3 §5), siempre decorativas: el mensaje
 * va en texto. Cuando la fase 4 entregue los AVIF (stickerPorMomento), se
 * cambian aquí.
 */
const LEYENDO = STICKERS[9]; // saskesita-10: búsqueda sin resultados
const SE_ASOMA = STICKERS[2]; // saskesita-03: filtros sin resultados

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
        <Image
          src={SE_ASOMA}
          alt=""
          aria-hidden
          width={96}
          height={96}
          className="mb-4 h-24 w-24 object-contain"
        />
        <p className="text-gris">No hay productos que coincidan con estos filtros.</p>
      </div>
    );
  }

  const buscado = f.exacto ? `"${f.q}"` : f.q;
  return (
    <div className="flex flex-col items-center py-12 text-center">
      <Image
        src={LEYENDO}
        alt=""
        aria-hidden
        width={96}
        height={96}
        className="mb-4 h-24 w-24 object-contain"
      />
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

      <p className="mb-5 text-[14px] text-gris">Consejo: prueba con menos palabras.</p>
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

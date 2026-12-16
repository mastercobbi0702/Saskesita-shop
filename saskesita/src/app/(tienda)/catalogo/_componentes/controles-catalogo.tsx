import EnlaceFiltro from "@/components/tienda/EnlaceFiltro";
import {
  chipsActivos,
  conDimension,
  FILTROS_VACIOS,
  ordenEfectivo,
  ordenesDisponibles,
  paginasVisibles,
  serializarFiltros,
  type Dimension,
  type Filtros,
  type Pestana,
} from "@/lib/catalogo/filtros";
import type { Faceta, ResultadoCatalogo } from "@/lib/catalogo/resultado";

/**
 * Controles del catálogo (Sección 6 §2.2). Todos son componentes de servidor
 * con enlaces: funcionan sin JS. Solo EnlaceFiltro es de cliente.
 */

const PESTANAS: { tipo: Pestana; etiqueta: string }[] = [
  { tipo: "todo", etiqueta: "Todo" },
  { tipo: "existencia", etiqueta: "En existencia" },
  { tipo: "preventa", etiqueta: "Preventas" },
];

const TITULO: Record<Dimension, string> = {
  categoria: "Categoría",
  franquicia: "Serie",
  fabricante: "Fabricante",
};

/** Más de 8 opciones: se muestran 8 y el resto en «Ver todas (n)». */
const VISIBLES = 8;

const OPCION =
  "flex min-h-[40px] items-center justify-between gap-3 rounded-[8px] px-3 text-sm transition-colors";
const ACTIVA = "bg-tinta text-crema";
const INACTIVA = "text-gris hover:bg-rosa-suave hover:text-tinta";

/** Pestañas: navegación con aria-current, no role=tablist (§2.2). Áreas de 44 px. */
export function Pestanas({ f }: { f: Filtros }) {
  return (
    <nav aria-label="Tipo de producto" data-lista-filtros className="mb-4 flex gap-2">
      {PESTANAS.map((p) => {
        const actual = f.tipo === p.tipo;
        return (
          <EnlaceFiltro
            key={p.tipo}
            href={serializarFiltros(f, { tipo: p.tipo })}
            actual={actual ? "page" : undefined}
            className={`inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full border px-4 text-[14px] font-semibold transition-colors md:flex-none ${
              actual ? "border-tinta bg-tinta text-crema" : "border-linea bg-white text-gris hover:text-tinta"
            }`}
          >
            {p.etiqueta}
          </EnlaceFiltro>
        );
      })}
    </nav>
  );
}

function Opcion({ f, d, o }: { f: Filtros; d: Dimension; o: Faceta }) {
  const activa = f[d] === o.slug;
  return (
    <li>
      <EnlaceFiltro
        href={serializarFiltros(f, conDimension(d, activa ? null : o.slug))}
        actual={activa ? "true" : undefined}
        className={`${OPCION} ${activa ? ACTIVA : INACTIVA}`}
      >
        <span>
          {activa && <span aria-hidden>✓ </span>}
          {o.nombre}
        </span>
        <span className="text-[12px]">{o.n}</span>
      </EnlaceFiltro>
    </li>
  );
}

/**
 * Grupos Categoría, Serie y Fabricante, cada uno con su conteo. Un grupo sin
 * opciones no se pinta (A.5: sin datos de series o fabricantes no hay filtro).
 * Tocar la opción activa la quita.
 */
export function GruposFiltro({ f, facetas }: { f: Filtros; facetas: ResultadoCatalogo["facetas"] }) {
  if (!facetas) return null;
  const grupos: [Dimension, Faceta[]][] = [
    ["categoria", facetas.categorias],
    ["franquicia", facetas.franquicias],
    ["fabricante", facetas.fabricantes],
  ];
  return (
    <div data-lista-filtros className="space-y-6">
      {grupos
        .filter(([, opciones]) => opciones.length > 0)
        .map(([d, opciones]) => (
          <div key={d} role="group" aria-label={TITULO[d]}>
            <p className="mb-2 text-[12px] uppercase tracking-[0.14em] text-dorado-osc">{TITULO[d]}</p>
            <ul>
              {opciones.slice(0, VISIBLES).map((o) => (
                <Opcion key={o.slug} f={f} d={d} o={o} />
              ))}
            </ul>
            {opciones.length > VISIBLES && (
              <details className="mt-1">
                <summary className="cursor-pointer px-3 py-2 text-[13px] text-rosa-osc">
                  Ver todas ({opciones.length})
                </summary>
                <ul>
                  {opciones.slice(VISIBLES).map((o) => (
                    <Opcion key={o.slug} f={f} d={d} o={o} />
                  ))}
                </ul>
              </details>
            )}
          </div>
        ))}
    </div>
  );
}

/** «Ordenar por» con enlaces: no navega con cada flecha del teclado (§0, choque 9). */
export function ListaOrden({ f }: { f: Filtros }) {
  const actual = ordenEfectivo(f);
  return (
    <ul data-lista-filtros>
      {ordenesDisponibles(f.tipo, f.q !== "").map((o) => (
        <li key={o.clave}>
          <EnlaceFiltro
            href={serializarFiltros(f, { orden: o.clave })}
            actual={actual === o.clave ? "true" : undefined}
            className={`${OPCION} ${actual === o.clave ? ACTIVA : INACTIVA}`}
          >
            {o.etiqueta}
          </EnlaceFiltro>
        </li>
      ))}
    </ul>
  );
}

/** Chips (32 px de alto, separación de 8 px: WCAG 2.5.8) y «Limpiar todo», que conserva la pestaña. */
export function Chips({
  f,
  nombres,
}: {
  f: Filtros;
  nombres: Partial<Record<Dimension, string | null | undefined>>;
}) {
  const chips = chipsActivos(f, nombres);
  if (chips.length === 0) return null;
  return (
    <div data-lista-filtros className="mb-3 flex flex-wrap items-center gap-2">
      {chips.map((c) => (
        <EnlaceFiltro
          key={c.clave}
          href={c.href}
          etiqueta={`Quitar filtro: ${c.etiqueta}`}
          className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-rosa-suave px-3 text-[13px] font-semibold text-rosa-osc"
        >
          {c.etiqueta} <span aria-hidden>✕</span>
        </EnlaceFiltro>
      ))}
      <EnlaceFiltro
        href={serializarFiltros({ ...FILTROS_VACIOS, tipo: f.tipo })}
        className="inline-flex min-h-[32px] items-center px-2 text-[13px] text-gris underline"
      >
        Limpiar todo
      </EnlaceFiltro>
    </div>
  );
}

/** Paginación numerada en escritorio; «Anterior · 2 de 5 · Siguiente» en el celular. */
export function PaginacionCatalogo({ f, totalPaginas }: { f: Filtros; totalPaginas: number }) {
  if (totalPaginas <= 1) return null;
  const actual = f.pagina;
  const ir = (p: number) => serializarFiltros(f, { pagina: p });
  const caja =
    "inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-full border border-linea px-3 text-sm text-tinta transition-colors hover:border-dorado";
  return (
    <nav
      aria-label="Paginación del catálogo"
      data-paginacion
      data-lista-filtros
      className="mt-10 flex items-center justify-center gap-2"
    >
      {actual > 1 && (
        <EnlaceFiltro href={ir(actual - 1)} rel="prev" className={caja}>
          Anterior
        </EnlaceFiltro>
      )}
      <span className="text-sm text-gris md:hidden">
        {actual} de {totalPaginas}
      </span>
      <ul className="hidden items-center gap-2 md:flex">
        {paginasVisibles(actual, totalPaginas).map((p, i) =>
          p === null ? (
            <li key={`hueco-${i}`} aria-hidden className="px-1 text-gris">
              …
            </li>
          ) : (
            <li key={p}>
              <EnlaceFiltro
                href={ir(p)}
                actual={p === actual ? "page" : undefined}
                etiqueta={`Página ${p}`}
                className={`${caja} ${p === actual ? "border-tinta bg-tinta text-crema" : ""}`}
              >
                {p}
              </EnlaceFiltro>
            </li>
          ),
        )}
      </ul>
      {actual < totalPaginas && (
        <EnlaceFiltro href={ir(actual + 1)} rel="next" className={caja}>
          Siguiente
        </EnlaceFiltro>
      )}
    </nav>
  );
}

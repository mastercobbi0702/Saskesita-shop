import type { Metadata } from "next";
import Link from "next/link";
import { OG_BASE } from "@/lib/seo";
import TarjetaProducto, { type Producto } from "@/components/tienda/TarjetaProducto";
import { SIZES_REJILLA_CATALOGO } from "@/components/tienda/rejillas";
import FocoTrasNavegar from "@/components/tienda/FocoTrasNavegar";
import {
  buscarCatalogo,
  obtenerCategorias,
  obtenerFranquicias,
  type CategoriaRow,
  type SerieRow,
} from "@/lib/datos/catalogo";
import {
  contarFiltros,
  FILTROS_VACIOS,
  ordenEfectivo,
  ordenesDisponibles,
  parsearFiltros,
  serializarFiltros,
  type Filtros,
} from "@/lib/catalogo/filtros";
import { obtenerConfigCheckout } from "@/lib/datos/config-publica";
import { politicaSeo } from "@/lib/catalogo/seo-catalogo";
import { agruparPorMes } from "@/lib/catalogo/agrupar-preventas";
import { hoyEnTienda } from "@/lib/checkout/entrega";
import {
  Chips,
  GruposFiltro,
  ListaOrden,
  PaginacionCatalogo,
  Pestanas,
} from "./_componentes/controles-catalogo";
import EstadoVacio from "./_componentes/estado-vacio";

type Parametros = Record<string, string | string[] | undefined>;

const DESCRIPCION =
  "Explora el catálogo de coleccionables japoneses: figuras, blind box, peluches y más, con filtros por categoría, serie y preventa.";

const RESUMEN =
  "flex min-h-[44px] cursor-pointer list-none items-center justify-center rounded-full border border-linea bg-white px-4 text-[13px] font-bold text-rosa-osc [&::-webkit-details-marker]:hidden";

/**
 * <title>: cambia solo con q o con un aterrizaje indexable. El anunciador de
 * Next lo lee en voz alta en cada navegación (Sección 6 §2.4).
 */
function tituloPestana(
  f: Filtros,
  categorias: CategoriaRow[] | null,
  series: SerieRow[] | null,
): string {
  if (f.q) return `Resultados para «${f.q}»`;
  const dimensiones = contarFiltros(f);
  if (f.tipo === "todo" && dimensiones === 1 && !f.fabricante) {
    const nombre = f.categoria
      ? categorias?.find((c) => c.slug === f.categoria)?.nombre
      : series?.find((s) => s.slug === f.franquicia)?.nombre;
    if (nombre) return nombre;
  }
  if (f.tipo === "preventa" && dimensiones === 0) return "Preventas";
  return "Catálogo";
}

/** SEO (§2.5): depende de los filtros y de si el slug existe; nunca del conteo. */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Parametros>;
}): Promise<Metadata> {
  const f = parsearFiltros(await searchParams);
  const [categorias, series] = await Promise.all([
    // Sin categorías (o si la lectura falla) el slug cuenta como válido: un
    // error nunca da noindex. El encabezado ya registra el error en este request.
    obtenerCategorias()
      .then((c) => (c.length > 0 ? c : null))
      .catch(() => null),
    obtenerFranquicias().catch(() => null),
  ]);
  const seo = politicaSeo(f, {
    categorias: categorias?.map((c) => c.slug) ?? null,
    series: series?.map((s) => s.slug) ?? null,
  });
  const title = `${tituloPestana(f, categorias, series)} · Saskesita`;
  return {
    title,
    description: DESCRIPCION,
    ...(seo.canonical ? { alternates: { canonical: seo.canonical } } : {}),
    ...(seo.indexar ? {} : { robots: { index: false, follow: true } }),
    openGraph: {
      ...OG_BASE,
      url: seo.canonical ?? "/catalogo",
      title,
      description: DESCRIPCION,
    },
  };
}

/** Rejilla de tarjetas: las dos primeras del listado completo van con prioridad (LCP). */
function Rejilla({
  productos,
  inicio = 0,
  avisoPrivacidadActivo,
}: {
  productos: Producto[];
  inicio?: number;
  avisoPrivacidadActivo: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-[26px] lg:grid-cols-3">
      {productos.map((p, i) => (
        <TarjetaProducto
          key={p.id}
          producto={p}
          prioridad={inicio + i < 2}
          aparece={inicio + i > 1}
          sizes={SIZES_REJILLA_CATALOGO}
          avisoPrivacidadActivo={avisoPrivacidadActivo}
        />
      ))}
    </div>
  );
}

export default async function CatalogoPage({
  searchParams,
}: {
  searchParams: Promise<Parametros>;
}) {
  const f = parsearFiltros(await searchParams);
  // Un error de datos LANZA (lo pinta error.tsx): nunca una página vacía cacheada.
  const r = await buscarCatalogo(f, { facetas: true });
  // La misma lectura que ya hizo buscarCatalogo (cache() la deduplica en el request).
  const { pedidoConfiableActivo } = await obtenerConfigCheckout();
  const totalPaginas = Math.max(1, Math.ceil(r.total / Math.max(1, r.porPagina)));
  const fueraDeRango = r.total > 0 && f.pagina > totalPaginas;

  // Con q y 0 resultados dentro de una pestaña o filtro: ¿hay en todo el catálogo? (§2.3)
  const conFiltros = f.tipo !== "todo" || contarFiltros(f) > 0;
  const enTodo =
    f.q && r.total === 0 && conFiltros
      ? (await buscarCatalogo({ ...FILTROS_VACIOS, q: f.q, exacto: f.exacto }, { porPagina: 0 })).total
      : 0;

  const nombres = {
    categoria: r.contexto.categoria?.nombre,
    franquicia: r.contexto.franquicia?.nombre,
    fabricante: r.contexto.fabricante?.nombre,
  };
  const titulo = f.q
    ? `Resultados para «${f.q}»`
    : (nombres.categoria ??
      nombres.franquicia ??
      nombres.fabricante ??
      (f.tipo === "preventa" ? "Preventas" : "Catálogo"));
  const orden = ordenEfectivo(f);
  const etiquetaOrden =
    ordenesDisponibles(f.tipo, f.q !== "").find((o) => o.clave === orden)?.etiqueta ??
    "Más recientes";
  const grupos =
    f.tipo === "preventa" && orden === "llegada"
      ? agruparPorMes(r.productos, hoyEnTienda().slice(0, 7))
      : null;
  const estado =
    `${r.total} ${r.total === 1 ? "producto" : "productos"}` +
    (totalPaginas > 1 && !fueraDeRango ? ` · página ${f.pagina} de ${totalPaginas}` : "");
  const aviso =
    r.modo === "parecida"
      ? `No encontramos «${f.q}» tal cual; te mostramos lo más parecido.`
      : r.modo === "parcial"
        ? "Mostramos productos que coinciden con parte de tu búsqueda."
        : null;

  return (
    <div className="mx-auto max-w-[1180px] px-7 py-6 md:py-10">
      <FocoTrasNavegar />

      {/* Migas: una sola línea */}
      <div className="mb-3 truncate text-[12.5px] tracking-[0.04em] text-gris">
        <Link href="/" className="hover:text-dorado">
          Inicio
        </Link>{" "}
        / {titulo}
      </div>

      {/* Destino del foco al filtrar: scroll-margin para no quedar bajo el encabezado fijo (2.4.11). */}
      <h1
        id="resultados"
        tabIndex={-1}
        className="mb-4 scroll-mt-40 font-serif text-[28px] font-medium italic md:text-[30px]"
      >
        {titulo}
      </h1>

      <Pestanas f={f} />

      <div className="grid grid-cols-1 gap-8 md:grid-cols-[230px_1fr] md:gap-10">
        {/* Escritorio: filtros siempre abiertos */}
        <aside aria-label="Filtros" className="hidden space-y-7 md:block">
          <a href="#productos" className="sr-only focus:not-sr-only">
            Saltar a los productos
          </a>
          <GruposFiltro f={f} facetas={r.facetas} />
          <div>
            <p className="mb-2 text-[12px] uppercase tracking-[0.14em] text-dorado-osc">
              Ordenar por
            </p>
            <ListaOrden f={f} />
          </div>
        </aside>

        <section aria-labelledby="resultados">
          {/* Celular: filtros y orden plegables (<details>, 0 KB de JS) */}
          <div className="mb-3 flex flex-wrap gap-2 md:hidden">
            <details className="grow basis-[40%] open:basis-full">
              <summary className={RESUMEN}>Filtros ({contarFiltros(f)})</summary>
              <div className="mt-2 rounded-[12px] border border-linea bg-white p-3">
                <GruposFiltro f={f} facetas={r.facetas} />
              </div>
            </details>
            <details className="grow basis-[40%] open:basis-full">
              <summary className={RESUMEN}>Ordenar: {etiquetaOrden}</summary>
              <div className="mt-2 rounded-[12px] border border-linea bg-white p-3">
                <ListaOrden f={f} />
              </div>
            </details>
          </div>

          <Chips f={f} nombres={nombres} />

          {/* Una sola región de estado, siempre en el mismo lugar (también con 0). */}
          <p role="status" className="mb-1 text-[13px] text-gris">
            {estado}
          </p>
          {aviso && <p className="mb-4 text-[14px] text-tinta">{aviso}</p>}

          {fueraDeRango ? (
            <div className="py-16 text-center">
              <p className="mb-3 text-gris">Esta página ya no existe.</p>
              <Link
                href={serializarFiltros(f, { pagina: totalPaginas })}
                className="font-semibold text-rosa-osc underline"
              >
                Ir a la última página ({totalPaginas})
              </Link>
            </div>
          ) : r.total === 0 ? (
            <EstadoVacio f={f} resultado={r} enTodo={enTodo} />
          ) : (
            <>
              <h2 id="productos" tabIndex={-1} className="sr-only">
                Productos
              </h2>
              {grupos ? (
                grupos.map((g, i) => (
                  <section key={g.clave} aria-labelledby={`mes-${g.clave}`} className="mb-10">
                    <h2 id={`mes-${g.clave}`} className="mb-4 font-serif text-[20px] text-tinta">
                      {g.titulo}
                    </h2>
                    <Rejilla
                      productos={g.items}
                      inicio={grupos.slice(0, i).reduce((s, x) => s + x.items.length, 0)}
                      avisoPrivacidadActivo={pedidoConfiableActivo}
                    />
                  </section>
                ))
              ) : (
                <Rejilla productos={r.productos} avisoPrivacidadActivo={pedidoConfiableActivo} />
              )}
              <PaginacionCatalogo f={f} totalPaginas={totalPaginas} />
            </>
          )}
        </section>
      </div>
    </div>
  );
}

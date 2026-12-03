import type { Metadata } from "next";
import { OG_BASE } from "@/lib/seo";
import Link from "next/link";
import TarjetaProducto from "@/components/tienda/TarjetaProducto";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import { SIZES_REJILLA_CATALOGO } from "@/components/tienda/rejillas";
import {
  listarProductosPaginado,
  obtenerCategorias,
  type FiltrosCatalogo,
} from "@/lib/datos/catalogo";

type Params = {
  categoria?: string;
  orden?: string;
  preventa?: string;
  disponibles?: string;
  q?: string;
  pagina?: string;
};

/** Construye un querystring conservando los filtros y cambiando algunos. */
function conParams(actuales: Params, cambios: Partial<Params>): string {
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries({ ...actuales, ...cambios })) {
    if (v) merged[k] = String(v);
  }
  // Cambiar un filtro vuelve a la página 1; solo se conserva `pagina` cuando el
  // propio enlace de paginación la fija explícitamente.
  if (!("pagina" in cambios)) delete merged.pagina;
  const qs = new URLSearchParams(merged).toString();
  return qs ? `/catalogo?${qs}` : "/catalogo";
}

export const metadata: Metadata = {
  title: "Catálogo · Saskesita",
  description:
    "Explora el catálogo de coleccionables japoneses: figuras, blind box, peluches y más, con filtros por categoría, disponibilidad y preventa.",
  // Canonical hacia /catalogo sin querystring: las variantes filtradas
  // (?categoria=, ?orden=, ?q=…) son la misma página y canonicalizan a la
  // base. Se resuelve a URL absoluta con el metadataBase del layout raíz.
  alternates: { canonical: "/catalogo" },
  // og:title propio del catálogo (en vez del genérico del layout). `openGraph`
  // reemplaza al del layout (no se fusiona): OG_BASE trae la imagen de marca,
  // siteName y locale, que antes se perdían al compartir /catalogo.
  openGraph: {
    ...OG_BASE,
    url: "/catalogo",
    title: "Catálogo · Saskesita",
    description:
      "Explora el catálogo de coleccionables japoneses: figuras, blind box, peluches y más.",
  },
};

const ORDENES: { clave: FiltrosCatalogo["orden"]; etiqueta: string }[] = [
  { clave: "nuevos", etiqueta: "Más recientes" },
  { clave: "precio_asc", etiqueta: "Precio: menor a mayor" },
  { clave: "precio_desc", etiqueta: "Precio: mayor a menor" },
];

export default async function CatalogoPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const sp = await searchParams;
  const consulta = sp.q?.trim();
  const filtros: FiltrosCatalogo = {
    categoria: sp.categoria,
    orden: (sp.orden as FiltrosCatalogo["orden"]) ?? "nuevos",
    preventa: sp.preventa === "1",
    disponibles: sp.disponibles === "1",
    q: consulta,
  };

  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const [categorias, { productos, hayMas }] = await Promise.all([
    obtenerCategorias(),
    listarProductosPaginado(filtros, pagina),
  ]);

  const categoriaActiva = categorias.find((c) => c.slug === sp.categoria);
  const titulo = consulta
    ? `Resultados para «${consulta}»`
    : categoriaActiva
      ? categoriaActiva.nombre
      : "Catálogo";

  const claseChip = (activo: boolean) =>
    `block rounded-[8px] px-3 py-2 text-sm transition-colors ${
      activo
        ? "bg-tinta text-crema"
        : "text-gris hover:bg-rosa-suave hover:text-tinta"
    }`;

  return (
    <>
        <div className="mx-auto max-w-[1180px] px-7 py-10">
          {/* Migas */}
          <div className="mb-6 text-[12.5px] tracking-[0.04em] text-gris">
            <Link href="/" className="hover:text-dorado">
              Inicio
            </Link>{" "}
            / {titulo}
          </div>

          <div className="grid grid-cols-1 gap-10 md:grid-cols-[230px_1fr]">
            {/* FILTROS */}
            <aside className="space-y-7">
              <div>
                <h2 className="mb-3 text-[12px] uppercase tracking-[0.14em] text-dorado-osc">
                  Categorías
                </h2>
                <Link
                  href={conParams(sp, { categoria: undefined })}
                  className={claseChip(!sp.categoria)}
                >
                  Todas
                </Link>
                {categorias.map((c) => (
                  <Link
                    key={c.id}
                    href={conParams(sp, { categoria: c.slug })}
                    className={claseChip(sp.categoria === c.slug)}
                  >
                    {c.nombre}
                  </Link>
                ))}
              </div>

              <div>
                <h2 className="mb-3 text-[12px] uppercase tracking-[0.14em] text-dorado-osc">
                  Disponibilidad
                </h2>
                <Link
                  href={conParams(sp, {
                    disponibles: sp.disponibles === "1" ? undefined : "1",
                  })}
                  className={claseChip(sp.disponibles === "1")}
                >
                  En existencia
                </Link>
                <Link
                  href={conParams(sp, {
                    preventa: sp.preventa === "1" ? undefined : "1",
                  })}
                  className={claseChip(sp.preventa === "1")}
                >
                  En preventa
                </Link>
              </div>

              <div>
                <h2 className="mb-3 text-[12px] uppercase tracking-[0.14em] text-dorado-osc">
                  Ordenar por
                </h2>
                {ORDENES.map((o) => (
                  <Link
                    key={o.clave}
                    href={conParams(sp, { orden: o.clave })}
                    className={claseChip((sp.orden ?? "nuevos") === o.clave)}
                  >
                    {o.etiqueta}
                  </Link>
                ))}
              </div>
            </aside>

            {/* RESULTADOS */}
            <section>
              <div className="mb-6 flex items-baseline justify-between border-b border-linea pb-4">
                <h1 className="font-serif text-[30px] font-medium italic">
                  {titulo}
                </h1>
                <span className="text-[13px] text-gris">
                  {productos.length}{" "}
                  {productos.length === 1 ? "producto" : "productos"}
                </span>
              </div>

              {productos.length === 0 ? (
                <div className="py-16 text-center text-gris">
                  {/* Sección 3 §5: «Leyendo» si buscó algo; «Se asoma» si los filtros no dejan nada. La 7b lo reemplaza por su EstadoVacio. */}
                  <span className="relative mx-auto mb-3 block h-[110px] w-[110px]">
                    <MascotaTrasCarga
                      momento={consulta ? "leyendo" : "se_asoma"}
                      tamano={110}
                      chispas={false}
                      className="inset-0"
                    />
                  </span>
                  <p>
                    {consulta
                      ? `No encontramos productos para «${consulta}».`
                      : "No hay productos que coincidan con estos filtros."}
                  </p>
                  {consulta ? <p className="mt-1 text-[14px]">¿Probamos otra palabra?</p> : null}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-[26px] lg:grid-cols-3">
                  {productos.map((producto, i) => (
                    <TarjetaProducto
                      key={producto.id}
                      producto={producto}
                      prioridad={i < 2}
                      aparece={i > 1}
                      sizes={SIZES_REJILLA_CATALOGO}
                    />
                  ))}
                </div>
              )}

              {/* C-035: paginación. Prev/Next conservan los filtros; cambiar un
                  filtro vuelve a página 1 (ver conParams). */}
              {(pagina > 1 || hayMas) && (
                <nav
                  aria-label="Paginación del catálogo"
                  className="mt-10 flex items-center justify-center gap-4"
                >
                  {pagina > 1 ? (
                    <Link
                      href={conParams(sp, { pagina: String(pagina - 1) })}
                      rel="prev"
                      className="rounded-[8px] border border-linea px-4 py-2 text-sm text-tinta transition-colors hover:border-dorado"
                    >
                      ← Anterior
                    </Link>
                  ) : (
                    <span
                      aria-disabled="true"
                      className="rounded-[8px] border border-linea px-4 py-2 text-sm text-gris"
                    >
                      ← Anterior
                    </span>
                  )}
                  <span className="text-sm text-gris">Página {pagina}</span>
                  {hayMas ? (
                    <Link
                      href={conParams(sp, { pagina: String(pagina + 1) })}
                      rel="next"
                      className="rounded-[8px] border border-linea px-4 py-2 text-sm text-tinta transition-colors hover:border-dorado"
                    >
                      Siguiente →
                    </Link>
                  ) : (
                    <span
                      aria-disabled="true"
                      className="rounded-[8px] border border-linea px-4 py-2 text-sm text-gris"
                    >
                      Siguiente →
                    </span>
                  )}
                </nav>
              )}
            </section>
          </div>
        </div>
    </>
  );
}

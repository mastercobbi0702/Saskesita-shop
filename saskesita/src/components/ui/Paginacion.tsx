import Link from "next/link";

/**
 * Controles de paginación basados en el query param `?pagina=N` (0-indexado).
 *
 * Es un Server Component: renderiza enlaces «Anterior / Siguiente» que cambian
 * solo el parámetro `pagina`, conservando el resto de la URL (filtros, etc.).
 * No se muestra si todo cabe en una sola página.
 *
 * Uso típico en una página de servidor:
 *   const pagina = Math.max(0, Number(sp.pagina ?? 0));
 *   const { filas, total } = await listarPedidos(filtro, pagina);
 *   ...
 *   <Paginacion pagina={pagina} total={total} porPagina={25}
 *     parametros={{ estado: filtro ?? "" }} basePath="/panel/pedidos" />
 */
export default function Paginacion({
  pagina,
  total,
  porPagina,
  basePath,
  parametros = {},
}: {
  /** Página actual, 0-indexada. */
  pagina: number;
  /** Total de filas (count exact). */
  total: number;
  /** Filas por página. */
  porPagina: number;
  /** Ruta base, ej. "/panel/pedidos". */
  basePath: string;
  /** Otros parámetros de query a conservar (filtros). */
  parametros?: Record<string, string>;
}) {
  const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
  if (totalPaginas <= 1) return null;

  const construirHref = (p: number) => {
    const qs = new URLSearchParams(parametros);
    if (p > 0) qs.set("pagina", String(p));
    else qs.delete("pagina");
    const cadena = qs.toString();
    return cadena ? `${basePath}?${cadena}` : basePath;
  };

  const hayAnterior = pagina > 0;
  const haySiguiente = pagina < totalPaginas - 1;
  const claseLink =
    "inline-flex items-center rounded-full border border-linea px-4 py-2 text-[13px] font-medium text-tinta transition-colors hover:border-rosa-vivo hover:text-rosa-vivo";
  const claseInerte =
    "inline-flex items-center rounded-full border border-linea px-4 py-2 text-[13px] font-medium text-gris opacity-40";

  return (
    <nav
      className="mt-6 flex items-center justify-between gap-3"
      aria-label="Paginación"
    >
      {hayAnterior ? (
        <Link href={construirHref(pagina - 1)} className={claseLink} rel="prev">
          ← Anterior
        </Link>
      ) : (
        <span className={claseInerte} aria-disabled="true">
          ← Anterior
        </span>
      )}

      <span className="text-[13px] text-gris">
        Página <b className="text-tinta">{pagina + 1}</b> de{" "}
        <b className="text-tinta">{totalPaginas}</b>
        <span className="ml-2 text-[12px]">({total} en total)</span>
      </span>

      {haySiguiente ? (
        <Link href={construirHref(pagina + 1)} className={claseLink} rel="next">
          Siguiente →
        </Link>
      ) : (
        <span className={claseInerte} aria-disabled="true">
          Siguiente →
        </span>
      )}
    </nav>
  );
}

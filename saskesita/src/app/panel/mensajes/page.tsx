import Link from "next/link";
import Paginacion from "@/components/ui/Paginacion";
import { requiereRol } from "@/lib/auth/roles";
import {
  cuandoFila,
  FILTROS_BANDEJA,
  filtroDe,
  hrefBandeja,
  nombreFila,
  POR_PAGINA_BANDEJA,
  textoUltimo,
  textoVacio,
} from "@/lib/chat/bandeja";
import { leerBandeja } from "@/lib/chat/leer";
import { limpiarBusqueda } from "@/lib/panel/busqueda";
import { EncabezadoPanel } from "../_componentes/etiquetas";

/**
 * Bandeja de mensajes del panel (diseño 5.3). Solo conversaciones con al menos un mensaje, 25 por página: primero
 * las sin contestar, de la que más espera a la que menos, y después las demás por su último mensaje (el orden lo
 * da la base). Cada renglón entero enlaza a la conversación; va en negritas si tiene mensajes sin leer. Abrir la
 * bandeja no marca nada como leído.
 */
export default async function PaginaMensajes({
  searchParams,
}: {
  searchParams: Promise<{ filtro?: string; q?: string | string[]; pagina?: string }>;
}) {
  await requiereRol(["administradora", "auxiliar"]);

  const sp = await searchParams;
  const filtro = filtroDe(sp.filtro);
  const q = limpiarBusqueda(sp.q) || null;
  // Paginacion es 0-indexada; la base cuenta desde 1.
  const pagina = Math.min(100_000, Math.max(0, Math.floor(Number(sp.pagina ?? 0)) || 0));
  const bandeja = await leerBandeja(filtro, q, pagina + 1);

  return (
    <div>
      <EncabezadoPanel titulo="Mensajes" subtitulo="Lo que te escriben las clientas desde la tienda web." />

      <nav aria-label="Filtrar conversaciones" className="mb-4 flex flex-wrap gap-2">
        {FILTROS_BANDEJA.map((f) => {
          const activo = f.filtro === filtro;
          return (
            <Link
              key={f.filtro}
              href={hrefBandeja(f.filtro, q)}
              aria-current={activo ? "page" : undefined}
              // text-rosa-osc: rosa-vivo sobre rosa-suave da 3.77, bajo AA (como en validacion-pagos).
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                activo ? "border-rosa-vivo bg-rosa-suave text-rosa-osc" : "border-linea bg-white text-gris hover:border-dorado"
              }`}
            >
              {f.etiqueta}
            </Link>
          );
        })}
      </nav>

      <form role="search" method="get" action="/panel/mensajes" className="mb-5 flex flex-wrap items-center gap-2">
        {filtro !== "todas" ? <input type="hidden" name="filtro" value={filtro} /> : null}
        <label htmlFor="buscar-mensajes" className="sr-only">
          Buscar por nombre, correo o número de pedido
        </label>
        <input
          id="buscar-mensajes"
          type="search"
          name="q"
          defaultValue={q ?? ""}
          maxLength={200}
          placeholder="Buscar por nombre, correo o número de pedido"
          className="w-full max-w-md rounded-[10px] border border-linea bg-white px-3 py-2 text-sm text-tinta placeholder:text-gris focus:border-rosa-vivo"
        />
        <button
          type="submit"
          className="rounded-full border border-dorado bg-white px-4 py-1.5 text-xs text-dorado-osc transition-colors hover:bg-[#fdf6ea]"
        >
          Buscar
        </button>
      </form>

      {bandeja === null ? (
        <p role="alert" className="rounded-md border border-linea bg-white px-6 py-10 text-center text-sm text-[#9a4a4a]">
          No se pudieron leer los mensajes. Recarga la página.
        </p>
      ) : bandeja.filas.length === 0 ? (
        <p className="rounded-md border border-linea bg-white px-6 py-10 text-center text-sm text-gris">
          {textoVacio(filtro, q)}
        </p>
      ) : (
        <ul className="divide-y divide-linea overflow-hidden rounded-md border border-linea bg-white">
          {bandeja.filas.map((f) => {
            const ultimo = textoUltimo(f);
            return (
              <li key={f.id}>
                <Link
                  href={`/panel/mensajes/${f.id}`}
                  prefetch={false}
                  className={`block px-4 py-3 transition-colors hover:bg-crema ${f.sin_leer ? "font-semibold" : ""}`}
                >
                  <span className="flex flex-wrap items-baseline gap-x-3">
                    <span className="text-tinta">{nombreFila(f)}</span>
                    {f.pedido_numero ? <span className="font-mono text-xs text-gris">{f.pedido_numero}</span> : null}
                    <span className="ml-auto text-xs text-gris">{cuandoFila(f)}</span>
                  </span>
                  <span className={`mt-1 block truncate text-sm ${ultimo.soloFotos ? "text-gris" : "text-tinta"}`}>
                    {ultimo.soloFotos ? <span aria-hidden="true">🖼️ </span> : null}
                    {ultimo.texto}
                  </span>
                  {f.sin_leer ? <span className="sr-only"> · sin leer</span> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {bandeja ? (
        <Paginacion
          pagina={pagina}
          total={bandeja.total}
          porPagina={POR_PAGINA_BANDEJA}
          basePath="/panel/mensajes"
          parametros={{ ...(filtro !== "todas" ? { filtro } : {}), ...(q ? { q } : {}) }}
        />
      ) : null}
    </div>
  );
}

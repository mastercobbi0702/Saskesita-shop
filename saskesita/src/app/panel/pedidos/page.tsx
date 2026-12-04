import { formatearInstante } from "@/lib/fechas";
import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarPedidos } from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import Paginacion from "@/components/ui/Paginacion";
import {
  BadgeEstado,
  EncabezadoPanel,
  etiquetaMetodo,
} from "../_componentes/etiquetas";
import type { EstadoPedido } from "@/types/database";

// Filas por página en el listado de pedidos.
const POR_PAGINA = 25;

/**
 * Listado de pedidos del panel, con filtro por estado vía `searchParams`.
 * Cada fila enlaza al detalle `/panel/pedidos/[id]`.
 */

// Filtros rápidos disponibles (etiqueta + estado o "todos").
const FILTROS: { etiqueta: string; estado?: EstadoPedido }[] = [
  { etiqueta: "Todos" },
  { etiqueta: "Por validar", estado: "por_validar" },
  { etiqueta: "Pagado", estado: "pagado" },
  { etiqueta: "Preventa", estado: "preventa_anticipo" },
  { etiqueta: "En preparación", estado: "en_preparacion" },
  { etiqueta: "Enviado", estado: "enviado" },
  { etiqueta: "Entregado", estado: "entregado" },
  { etiqueta: "Cancelado", estado: "cancelado" },
];

const ESTADOS_VALIDOS = new Set<EstadoPedido>(
  FILTROS.filter((f) => f.estado).map((f) => f.estado as EstadoPedido),
);

function formatearFecha(iso: string): string {
  return formatearInstante(iso, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export default async function PaginaPedidos({
  searchParams,
}: {
  searchParams: Promise<{ estado?: string; pagina?: string }>;
}) {
  await requiereRol(["administradora", "auxiliar"]);

  const sp = await searchParams;
  const estado = sp.estado;
  const filtro =
    estado && ESTADOS_VALIDOS.has(estado as EstadoPedido)
      ? (estado as EstadoPedido)
      : undefined;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));

  const { filas: pedidos, total } = await listarPedidos(
    filtro,
    pagina,
    POR_PAGINA,
  );

  return (
    <div>
      <EncabezadoPanel
        titulo="Pedidos"
        subtitulo={`${total} ${
          filtro ? "pedido(s) con este estado" : "pedidos en total"
        }`}
      />

      {/* Chips de filtro */}
      <nav className="mb-5 flex flex-wrap gap-2">
        {FILTROS.map((f) => {
          const activo = f.estado === filtro || (!f.estado && !filtro);
          const href = f.estado
            ? `/panel/pedidos?estado=${f.estado}`
            : "/panel/pedidos";
          return (
            <Link
              key={f.etiqueta}
              href={href}
              className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                activo
                  ? "border-rosa-vivo bg-rosa-suave text-rosa-vivo"
                  : "border-linea bg-white text-gris hover:border-dorado"
              }`}
            >
              {f.etiqueta}
            </Link>
          );
        })}
      </nav>

      <div className="overflow-x-auto rounded-md border border-linea bg-white">
        {pedidos.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-gris">
            No hay pedidos que mostrar.
          </p>
        ) : (
          // `min-w` evita que las 7 columnas se aplasten; el contenedor hace
          // scroll horizontal en móvil en vez de recortar (antes overflow-hidden).
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b border-linea text-left text-xs uppercase tracking-wider text-gris">
                <th className="px-4 py-3 font-semibold">Pedido</th>
                <th className="px-4 py-3 font-semibold">Cliente</th>
                <th className="px-4 py-3 font-semibold">Fecha</th>
                <th className="px-4 py-3 font-semibold">Método</th>
                <th className="px-4 py-3 font-semibold">Total</th>
                <th className="px-4 py-3 font-semibold">Estado</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {pedidos.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-linea last:border-0 hover:bg-crema"
                >
                  <td className="px-4 py-3 font-mono text-tinta">
                    #{p.numero.replace(/^#+/, "")}
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-tinta">
                      {p.es_invitado ? "Invitado" : p.email}
                    </div>
                    <div className="text-xs text-gris">{p.email}</div>
                  </td>
                  <td className="px-4 py-3 text-gris">
                    {formatearFecha(p.creado_en)}
                  </td>
                  <td className="px-4 py-3 text-gris">
                    {etiquetaMetodo(p.metodo_pago)}
                  </td>
                  <td className="px-4 py-3 font-mono text-tinta">
                    {pesos(p.total)}
                  </td>
                  <td className="px-4 py-3">
                    <BadgeEstado estado={p.estado} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/panel/pedidos/${p.id}`}
                      className="text-dorado-osc hover:underline"
                    >
                      Ver
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA}
        basePath="/panel/pedidos"
        parametros={filtro ? { estado: filtro } : {}}
      />
    </div>
  );
}

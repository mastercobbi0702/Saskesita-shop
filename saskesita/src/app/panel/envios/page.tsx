import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { listarPedidosEnvio, ESTADOS_ENVIO } from "@/lib/datos/envios-admin";
import { pesos } from "@/lib/formato";
import Paginacion from "@/components/ui/Paginacion";
import {
  BadgeEstado,
  EncabezadoPanel,
} from "../_componentes/etiquetas";
import { PanelAccionesPedido } from "../pedidos/[id]/_componentes/panel-acciones-pedido";
import type { EstadoPedido } from "@/types/database";

// Filas por página en la bandeja de envíos.
const POR_PAGINA = 25;

/**
 * Bandeja de envíos: pedidos en estados `pagado` / `en_preparacion` /
 * `enviado` / `en_reparto`, filtrables por estado. Cada tarjeta muestra
 * cliente, destino, total, paquetería y guía, con acciones rápidas para
 * capturar la guía y avanzar el estado (mismo Client Component que el detalle).
 */

// Filtros rápidos (etiqueta + estado de envío o "todos").
const FILTROS: { etiqueta: string; estado?: EstadoPedido }[] = [
  { etiqueta: "Todos" },
  { etiqueta: "Pagado", estado: "pagado" },
  { etiqueta: "En preparación", estado: "en_preparacion" },
  { etiqueta: "Enviado", estado: "enviado" },
  { etiqueta: "En reparto", estado: "en_reparto" },
];

const ESTADOS_VALIDOS = new Set<EstadoPedido>(ESTADOS_ENVIO);

const PAQUETERIA_TEXTO: Record<string, string> = {
  estafeta: "Estafeta",
  fedex: "FedEx",
  correos: "Correos de México",
};

export default async function PaginaEnvios({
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

  const { filas: pedidos, total } = await listarPedidosEnvio(
    filtro,
    pagina,
    POR_PAGINA,
  );

  return (
    <div>
      <EncabezadoPanel
        titulo="Envíos"
        subtitulo={`${total} ${
          filtro ? "pedido(s) con este estado" : "pedido(s) en la bandeja"
        }`}
      />

      {/* Chips de filtro */}
      <nav className="mb-5 flex flex-wrap gap-2">
        {FILTROS.map((f) => {
          const activo = f.estado === filtro || (!f.estado && !filtro);
          const href = f.estado
            ? `/panel/envios?estado=${f.estado}`
            : "/panel/envios";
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

      {pedidos.length === 0 ? (
        <div className="rounded-md border border-linea bg-white px-6 py-10 text-center text-sm text-gris">
          No hay pedidos en esta bandeja.
        </div>
      ) : (
        <div className="space-y-4">
          {pedidos.map((p) => (
            <article
              key={p.id}
              className="grid grid-cols-1 gap-5 rounded-md border border-linea bg-white p-5 lg:grid-cols-2"
            >
              {/* Resumen del pedido */}
              <div>
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <Link
                      href={`/panel/pedidos/${p.id}`}
                      className="font-serif text-lg text-tinta hover:underline"
                    >
                      Pedido #{p.numero}
                    </Link>
                    <p className="text-xs text-gris">
                      {p.destinatario ?? (p.esInvitado ? "Invitado" : p.email)}
                      {p.ciudad
                        ? ` · ${p.ciudad}${p.estadoEnvio ? `, ${p.estadoEnvio}` : ""}`
                        : ""}
                    </p>
                  </div>
                  <BadgeEstado estado={p.estado} />
                </div>

                <dl className="space-y-1.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-gris">Total</dt>
                    <dd className="font-mono text-tinta">{pesos(p.total)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gris">Artículos</dt>
                    <dd className="text-tinta">{p.numArticulos}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-gris">Paquetería</dt>
                    <dd className="text-tinta">
                      {p.paqueteria
                        ? (PAQUETERIA_TEXTO[p.paqueteria] ?? p.paqueteria)
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-gris">Guía</dt>
                    <dd className="break-all text-right font-mono text-tinta">
                      {p.guiaTracking ?? "—"}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Acciones rápidas (mismo componente que el detalle) */}
              <div className="lg:border-l lg:border-linea lg:pl-5">
                <PanelAccionesPedido
                  pedidoId={p.id}
                  estadoActual={p.estado}
                  paqueteriaActual={p.paqueteria}
                  guiaActual={p.guiaTracking}
                  compacto
                />
              </div>
            </article>
          ))}
        </div>
      )}

      <Paginacion
        pagina={pagina}
        total={total}
        porPagina={POR_PAGINA}
        basePath="/panel/envios"
        parametros={filtro ? { estado: filtro } : {}}
      />
    </div>
  );
}

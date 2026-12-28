import Link from "next/link";
import { requiereRol } from "@/lib/auth/roles";
import { FILTROS_ENVIO, listarPedidosEnvio, type FiltroEnvio } from "@/lib/datos/envios-admin";
import { pesos } from "@/lib/formato";
import { DIAS_HABILES_SIN_ENTREGAR } from "@/lib/hoy/tareas";
import Paginacion from "@/components/ui/Paginacion";
import { BadgeEstado, EncabezadoPanel } from "../_componentes/etiquetas";
import { PanelAccionesPedido } from "../pedidos/[id]/_componentes/panel-acciones-pedido";

// Filas por página en la bandeja de envíos.
const POR_PAGINA = 25;

/**
 * Bandeja de envíos (spec §8.5): pedidos en `pagado` / `en_preparacion` /
 * `enviado` / `en_reparto`, más los filtros «Esperando pago» (para no enviar lo
 * que no se ha cobrado), «Contra entrega por cobrar» y «Sin entregar» (los atorados
 * de «Hoy», D3). Cada tarjeta usa el mismo Client Component de acciones que el detalle.
 */

const FILTROS: { etiqueta: string; valor?: FiltroEnvio }[] = [
  { etiqueta: "Todos" },
  { etiqueta: "Pagado", valor: "pagado" },
  { etiqueta: "En preparación", valor: "en_preparacion" },
  { etiqueta: "Enviado", valor: "enviado" },
  { etiqueta: "En reparto", valor: "en_reparto" },
  { etiqueta: "Esperando pago", valor: "esperando_pago" },
  { etiqueta: "Contra entrega por cobrar", valor: "contra_entrega" },
  { etiqueta: "Sin entregar", valor: "sin_entregar" },
];

const VALIDOS = new Set<string>(FILTROS_ENVIO);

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
  const filtro = sp.estado && VALIDOS.has(sp.estado) ? (sp.estado as FiltroEnvio) : undefined;
  const pagina = Math.max(0, Number(sp.pagina ?? 0));

  const { filas: pedidos, total } = await listarPedidosEnvio(filtro, pagina, POR_PAGINA);

  return (
    <div>
      <EncabezadoPanel
        titulo="Envíos"
        subtitulo={`${total} ${filtro ? "pedido(s) con este filtro" : "pedido(s) en la bandeja"}`}
      />

      <nav className="mb-5 flex flex-wrap gap-2">
        {FILTROS.map((f) => {
          const activo = f.valor === filtro || (!f.valor && !filtro);
          const href = f.valor ? `/panel/envios?estado=${f.valor}` : "/panel/envios";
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

      {filtro === "sin_entregar" && (
        <p className="mb-4 text-sm text-tinta">
          Enviados sin entregar hace más de {DIAS_HABILES_SIN_ENTREGAR} días hábiles, del envío más viejo al más
          reciente.
        </p>
      )}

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
              <div>
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <Link href={`/panel/pedidos/${p.id}`} className="font-serif text-lg text-tinta hover:underline">
                      Pedido #{p.numero}
                    </Link>
                    <p className="text-xs text-gris">
                      {p.destinatario ?? (p.esInvitado ? "Invitado" : p.email)}
                      {p.ciudad ? ` · ${p.ciudad}${p.estadoEnvio ? `, ${p.estadoEnvio}` : ""}` : ""}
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
                      {p.paqueteria ? (PAQUETERIA_TEXTO[p.paqueteria] ?? p.paqueteria) : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-gris">Guía</dt>
                    <dd className="break-all text-right font-mono text-tinta">{p.guiaTracking ?? "—"}</dd>
                  </div>
                </dl>
              </div>

              <div className="lg:border-l lg:border-linea lg:pl-5">
                <PanelAccionesPedido
                  pedidoId={p.id}
                  estadoActual={p.estado}
                  metodoPago={p.metodoPago}
                  paqueteriaActual={p.paqueteria}
                  guiaActual={p.guiaTracking}
                  guiaExistencia={p.guiaExistencia}
                  cobroContraEntregaPendiente={p.cobroPendiente}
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

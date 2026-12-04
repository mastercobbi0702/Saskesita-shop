import { formatearInstante } from "@/lib/fechas";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requiereRol } from "@/lib/auth/roles";
import { obtenerPedido } from "@/lib/datos/admin";
import { pesos } from "@/lib/formato";
import { BadgeEstado, etiquetaMetodo } from "../../_componentes/etiquetas";
import { PanelAccionesPedido } from "./_componentes/panel-acciones-pedido";
import type { EstadoPago, Paqueteria } from "@/types/database";

/**
 * Detalle de un pedido: artículos, totales, pagos, dirección y datos del
 * cliente, con un panel de acciones para cambiar el estado y registrar la guía
 * de envío.
 */

const ESTADO_PAGO: Record<EstadoPago, string> = {
  pendiente: "Por validar",
  aprobado: "Aprobado",
  rechazado: "Rechazado",
};

function formatearFechaHora(iso: string): string {
  return formatearInstante(iso, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default async function PaginaPedidoDetalle({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requiereRol(["administradora", "auxiliar"]);

  const { id } = await params;
  const pedido = await obtenerPedido(id);
  if (!pedido) notFound();

  const dir = pedido.direccion_envio;
  const tienePreventa = pedido.pedido_items.some((i) => i.es_preventa);

  // Hay saldo de preventa pendiente si algún renglón de preventa lo conserva.
  const tienePreventaPorLiquidar = pedido.pedido_items.some(
    (i) => i.es_preventa && i.saldo_monto > 0,
  );
  // El pedido admite cancelación mientras no esté ya entregado o cancelado.
  const pedidoCancelable =
    pedido.estado !== "entregado" && pedido.estado !== "cancelado";
  // Contra entrega de contado todavía sin cobrar: la dueña registra el pago en
  // efectivo con el botón "Pagado" (las preventas se pagan por transferencia).
  const cobroEfectivoPendiente =
    pedido.metodo_pago === "contra_entrega" &&
    pedido.estado === "pendiente_pago" &&
    !tienePreventa;

  return (
    <div>
      <header className="mb-6">
        <div className="mb-1 text-xs text-gris">
          <Link href="/panel/pedidos" className="hover:underline">
            Pedidos
          </Link>{" "}
          / #{pedido.numero.replace(/^#+/, "")}
        </div>
        <div className="flex items-center justify-between gap-4">
          <h1 className="font-serif text-2xl text-tinta">
            Pedido #{pedido.numero.replace(/^#+/, "")}
          </h1>
          <BadgeEstado estado={pedido.estado} />
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Columna izquierda: artículos + dirección */}
        <div className="space-y-6 lg:col-span-2">
          <section className="rounded-md border border-linea bg-white p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-serif text-lg text-tinta">
                Artículos del pedido
              </h2>
              <span className="text-xs text-gris">
                {pedido.pedido_items.length} producto(s)
              </span>
            </div>

            <ul className="divide-y divide-linea">
              {pedido.pedido_items.map((it) => (
                <li
                  key={it.id}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <div>
                    <p className="text-tinta">{it.producto_nombre}</p>
                    {it.variante_desc ? (
                      <p className="text-xs text-gris">{it.variante_desc}</p>
                    ) : null}
                    {it.es_preventa ? (
                      <p className="text-xs text-rosa-vivo">Preventa</p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-6">
                    <span className="text-sm text-gris">×{it.cantidad}</span>
                    <span className="font-mono text-tinta">
                      {pesos(it.precio_unitario * it.cantidad)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            <div className="mt-4 space-y-2 border-t border-linea pt-4 text-sm">
              <div className="flex justify-between text-gris">
                <span>Subtotal</span>
                <span className="font-mono">{pesos(pedido.subtotal)}</span>
              </div>
              <div className="flex justify-between text-gris">
                <span>
                  Envío{pedido.paqueteria ? ` · ${pedido.paqueteria}` : ""}
                </span>
                <span className="font-mono">{pesos(pedido.envio_costo)}</span>
              </div>
              <div className="flex justify-between border-t border-linea pt-2 text-tinta">
                <span>Total</span>
                <span className="font-mono font-semibold">
                  {pesos(pedido.total)}
                </span>
              </div>
            </div>

            {tienePreventa ? (
              <div className="mt-4 rounded-sm border border-rosa-palo bg-rosa-suave/50 p-4 text-sm">
                <p className="mb-2 text-rosa-vivo">🌸 Pedido en preventa</p>
                <div className="flex justify-between text-gris">
                  <span>Anticipo pagado</span>
                  <span className="font-mono">
                    {pesos(
                      pedido.pedido_items.reduce(
                        (s, i) => s + i.anticipo_monto,
                        0,
                      ),
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-gris">
                  <span>Saldo pendiente</span>
                  <span className="font-mono">
                    {pesos(
                      pedido.pedido_items.reduce(
                        (s, i) => s + i.saldo_monto,
                        0,
                      ),
                    )}
                  </span>
                </div>
              </div>
            ) : null}
          </section>

          <section className="rounded-md border border-linea bg-white p-6">
            <h2 className="mb-4 font-serif text-lg text-tinta">
              Dirección de envío
            </h2>
            {dir ? (
              <address className="not-italic text-sm leading-relaxed text-gris">
                <span className="text-tinta">{dir.nombre_destinatario}</span>
                <br />
                {dir.calle}
                <br />
                {dir.ciudad}, {dir.estado}
                <br />
                C.P. {dir.cp}
                {dir.telefono ? (
                  <>
                    <br />
                    Tel. {dir.telefono}
                  </>
                ) : null}
                {dir.punto_entrega ? (
                  <>
                    <br />
                    Punto de entrega:{" "}
                    <span className="text-tinta">{dir.punto_entrega}</span>
                  </>
                ) : null}
              </address>
            ) : (
              <p className="text-sm text-gris">Sin dirección registrada.</p>
            )}
          </section>
        </div>

        {/* Columna derecha: pagos + cliente + acciones */}
        <div className="space-y-6">
          <section className="rounded-md border border-linea bg-white p-6">
            <h2 className="mb-4 font-serif text-lg text-tinta">Pagos</h2>
            {pedido.pagos.length === 0 ? (
              <p className="text-sm text-gris">Sin pagos registrados.</p>
            ) : (
              <ul className="space-y-3">
                {pedido.pagos.map((pg) => (
                  <li
                    key={pg.id}
                    className="rounded-sm border border-linea bg-crema p-3 text-sm"
                  >
                    <div className="flex justify-between">
                      <span className="text-gris">
                        {etiquetaMetodo(pg.tipo)}
                      </span>
                      <span className="font-mono text-tinta">
                        {pesos(pg.monto)}
                      </span>
                    </div>
                    <div className="mt-1 flex justify-between text-xs">
                      <span className="text-gris">
                        {formatearFechaHora(pg.creado_en)}
                      </span>
                      <span className="text-dorado-osc">
                        {ESTADO_PAGO[pg.estado]}
                      </span>
                    </div>
                    {pg.concepto === "saldo" ? (
                      <p className="mt-1 text-xs text-rosa-vivo">
                        Saldo de preventa
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {pedido.pagos.some((p) => p.estado === "pendiente") ? (
              <Link
                href="/panel/validacion-pagos"
                className="mt-3 inline-block text-xs text-dorado-osc hover:underline"
              >
                Validar en la bandeja de pagos →
              </Link>
            ) : null}
          </section>

          <section className="rounded-md border border-linea bg-white p-6">
            <h2 className="mb-4 font-serif text-lg text-tinta">Cliente</h2>
            <dl className="space-y-3 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wider text-gris">
                  Correo
                </dt>
                <dd className="text-tinta">{pedido.email}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-gris">
                  Teléfono
                </dt>
                <dd className="text-tinta">{pedido.telefono ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wider text-gris">
                  Tipo
                </dt>
                <dd className="text-tinta">
                  {pedido.es_invitado
                    ? "Compró como invitado"
                    : "Cliente registrado"}
                </dd>
              </div>
            </dl>
          </section>

          <section className="rounded-md border border-linea bg-white p-6">
            <h2 className="mb-4 font-serif text-lg text-tinta">Acciones</h2>
            <PanelAccionesPedido
              pedidoId={pedido.id}
              estadoActual={pedido.estado}
              paqueteriaActual={pedido.paqueteria as Paqueteria | null}
              guiaActual={pedido.guia_tracking}
              tienePreventaPorLiquidar={tienePreventaPorLiquidar}
              preventaListaEn={pedido.preventa_lista_en}
              pedidoCancelable={pedidoCancelable}
              cobroEfectivoPendiente={cobroEfectivoPendiente}
            />
          </section>
        </div>
      </div>
    </div>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { obtenerMiPedido } from "@/lib/datos/cuenta";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { obtenerUsuario } from "@/lib/auth/session";
import { pesos } from "@/lib/formato";
import BotonRastreo from "@/components/tienda/BotonRastreo";
import { stickerPorClave } from "@/lib/stickers";
import { presentacionEstado } from "../../_componentes/estado-pedido";
import { fechaCorta } from "../../_componentes/fecha";
import { ComprobantePedido } from "./_componentes/comprobante-pedido";
import { TicketCompra } from "@/components/tienda/TicketCompra";
import { BotonImprimirTicket } from "@/components/tienda/BotonImprimirTicket";
import { PortalImpresion } from "@/components/tienda/PortalImpresion";

export const metadata: Metadata = {
  title: "Detalle de pedido · Saskesita",
};

/** Etiqueta legible del método de pago del pedido. */
const NOMBRE_METODO_PAGO: Record<string, string> = {
  mercadopago: "Mercado Pago",
  spei_auto: "Transferencia SPEI",
  transferencia_manual: "Transferencia bancaria",
  contra_entrega: "Pago contra entrega",
};

/** Etiqueta legible de la paquetería del envío. */
const NOMBRE_PAQUETERIA: Record<string, string> = {
  estafeta: "Estafeta",
  fedex: "FedEx",
  correos: "Correos de México",
};

/**
 * Detalle completo de UN pedido del cliente con sesión. Server Component.
 * Vive dentro del layout de `/cuenta` (con su sidebar). El RLS garantiza que
 * `obtenerMiPedido` solo devuelve el pedido si pertenece al cliente; en caso
 * contrario devuelve null y mostramos un 404.
 */
export default async function DetallePedidoPage({
  params,
}: {
  params: Promise<{ numero: string }>;
}) {
  const { numero } = await params;
  const pedido = await obtenerMiPedido(numero);
  if (!pedido) notFound();

  const estado = presentacionEstado(pedido.estado);
  const items = pedido.pedido_items ?? [];
  const dir = pedido.direccion_envio;
  const tieneGuia =
    pedido.guia_tracking !== null && pedido.guia_tracking !== "";

  // Pago inicial por transferencia manual aún pendiente de validar: permitimos
  // subir el comprobante (NO los pagos de saldo de preventa, que se liquidan en
  // /cuenta/preventas con su propio flujo). El más reciente, por si hubo varios.
  const pagoTransferencia = (pedido.pagos ?? [])
    .filter(
      (p) =>
        p.tipo === "transferencia_manual" &&
        p.estado === "pendiente" &&
        p.concepto !== "saldo",
    )
    .sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1))[0];

  // Solo cargamos config + usuario si hace falta (hay un pago por subir).
  const config = pagoTransferencia ? await obtenerConfigCheckout() : null;
  const usuario = pagoTransferencia ? await obtenerUsuario() : null;

  return (
    <>
      {/* Volver */}
      <Link
        href="/cuenta"
        className="mb-5 inline-block text-[13px] text-gris transition-colors hover:text-rosa-vivo"
      >
        ← Volver a mis pedidos
      </Link>

      {/* Encabezado */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="h-[56px] w-[56px] shrink-0">
            <Image
              src={stickerPorClave(pedido.numero)}
              alt=""
              width={56}
              height={56}
              className="h-full w-full object-contain drop-shadow-[0_3px_6px_rgba(228,132,168,0.30)]"
            />
          </span>
          <div>
            <h1 className="font-serif text-[32px] font-medium italic text-tinta">
              Pedido #{pedido.numero}
            </h1>
            <p className="mt-0.5 text-sm text-gris">
              Realizado el {fechaCorta(pedido.creado_en)}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-[6px] rounded-full border px-[14px] py-[7px] text-[11.5px] uppercase tracking-[0.08em] ${estado.clases}`}
        >
          <span
            className="h-[7px] w-[7px] rounded-full bg-current"
            aria-hidden
          />
          {estado.etiqueta}
        </span>
      </div>

      {/* Imprimir / descargar ticket */}
      <div className="mb-[22px] flex justify-end">
        <BotonImprimirTicket />
      </div>

      {/* Renglones del pedido */}
      <section className="mb-[22px] overflow-hidden rounded-[16px] border border-linea bg-white">
        <h2 className="border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta">
          Artículos
        </h2>
        <ul>
          {items.map((it) => (
            <li
              key={it.id}
              className="flex flex-wrap items-start justify-between gap-3 border-b border-linea px-6 py-[18px] last:border-b-0"
            >
              <div className="min-w-0">
                <div className="font-serif text-[16px] text-tinta">
                  {it.producto_nombre}
                </div>
                {it.variante_desc ? (
                  <div className="mt-0.5 text-[13px] text-gris">
                    {it.variante_desc}
                  </div>
                ) : null}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-gris">
                  <span>Cantidad: {it.cantidad}</span>
                  {it.es_preventa ? (
                    <span className="inline-flex items-center rounded-full border border-rosa-vivo bg-rosa-vivo/10 px-[9px] py-[2px] text-[10.5px] uppercase tracking-[0.08em] text-rosa-vivo">
                      Preventa
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="text-right">
                <div className="font-serif text-[15px] text-tinta">
                  {pesos(it.precio_unitario * it.cantidad)}
                </div>
                {it.cantidad > 1 ? (
                  <div className="mt-0.5 text-[12px] text-gris">
                    {pesos(it.precio_unitario)} c/u
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-[22px] md:grid-cols-2">
        {/* Totales */}
        <section className="overflow-hidden rounded-[16px] border border-linea bg-white">
          <h2 className="border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta">
            Resumen
          </h2>
          <dl className="px-6 py-5 text-[14px]">
            <div className="flex items-center justify-between py-1.5">
              <dt className="text-gris">Subtotal</dt>
              <dd className="font-serif text-tinta">
                {pesos(pedido.subtotal)}
              </dd>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <dt className="text-gris">Envío</dt>
              <dd className="font-serif text-tinta">
                {pedido.envio_costo > 0 ? pesos(pedido.envio_costo) : "Gratis"}
              </dd>
            </div>
            <div className="mt-2 flex items-center justify-between border-t border-linea pt-3">
              <dt className="font-serif text-[16px] text-tinta">Total</dt>
              <dd className="font-serif text-[18px] text-tinta">
                {pesos(pedido.total)}
              </dd>
            </div>
            <div className="mt-4 border-t border-linea pt-3 text-[13px]">
              <span className="text-gris">Método de pago: </span>
              <span className="text-tinta">
                {pedido.metodo_pago
                  ? (NOMBRE_METODO_PAGO[pedido.metodo_pago] ??
                    pedido.metodo_pago)
                  : "Por definir"}
              </span>
            </div>
          </dl>
        </section>

        {/* Dirección de envío */}
        <section className="overflow-hidden rounded-[16px] border border-linea bg-white">
          <h2 className="border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta">
            Dirección de envío
          </h2>
          <div className="px-6 py-5 text-[14px] text-tinta">
            {dir ? (
              <address className="not-italic leading-relaxed">
                <div className="font-serif text-[15px]">
                  {dir.nombre_destinatario}
                </div>
                <div className="text-gris">{dir.calle}</div>
                <div className="text-gris">
                  {dir.ciudad}, {dir.estado} · CP {dir.cp}
                </div>
                {dir.telefono ? (
                  <div className="text-gris">Tel. {dir.telefono}</div>
                ) : null}
                {dir.punto_entrega ? (
                  <div className="mt-1 text-gris">
                    Punto de entrega:{" "}
                    <span className="text-tinta">{dir.punto_entrega}</span>
                  </div>
                ) : null}
              </address>
            ) : (
              <p className="text-gris">Sin dirección de envío registrada.</p>
            )}
          </div>
        </section>
      </div>

      {/* Subir comprobante (pago inicial por transferencia, pendiente) */}
      {pagoTransferencia && usuario ? (
        <section className="mt-[22px] overflow-hidden rounded-[16px] border border-linea bg-white">
          <h2 className="border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta">
            Completa tu transferencia
          </h2>
          <ComprobantePedido
            pagoId={pagoTransferencia.id}
            userId={usuario.id}
            monto={pagoTransferencia.monto}
            yaTieneComprobante={
              (pagoTransferencia.comprobantes?.length ?? 0) > 0
            }
            datosBancarios={config?.datosBancarios ?? null}
          />
        </section>
      ) : null}

      {/* Guía de rastreo */}
      {tieneGuia ? (
        <section className="mt-[22px] overflow-hidden rounded-[16px] border border-linea bg-white">
          <h2 className="border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta">
            Rastreo de tu envío
          </h2>
          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5 text-[14px]">
            <div>
              {pedido.paqueteria ? (
                <div className="text-gris">
                  Paquetería:{" "}
                  <span className="text-tinta">
                    {NOMBRE_PAQUETERIA[pedido.paqueteria] ?? pedido.paqueteria}
                  </span>
                </div>
              ) : null}
              <div className="mt-0.5 text-gris">
                Número de guía:{" "}
                <span className="font-serif text-[15px] text-tinta">
                  {pedido.guia_tracking}
                </span>
              </div>
            </div>
            <BotonRastreo
              paqueteria={pedido.paqueteria}
              guia={pedido.guia_tracking!}
            />
          </div>
        </section>
      ) : null}

      {/* Ticket imprimible/descargable: se monta en <body> con un portal y solo
          aparece al imprimir (ver TicketCompra + @media print). */}
      <PortalImpresion>
        <TicketCompra
          numero={pedido.numero}
          fechaISO={pedido.creado_en}
          email={pedido.email}
          items={items.map((it) => ({
            nombre: it.producto_nombre,
            variante: it.variante_desc,
            esPreventa: it.es_preventa,
            cantidad: it.cantidad,
            precioUnitario: it.precio_unitario,
          }))}
          subtotal={pedido.subtotal}
          envio={pedido.envio_costo}
          montoFinal={{ label: "Total", monto: pedido.total }}
          metodoPago={pedido.metodo_pago}
          paqueteria={pedido.paqueteria}
          direccion={
            dir && {
              nombre: dir.nombre_destinatario,
              calle: dir.calle,
              ciudad: dir.ciudad,
              estado: dir.estado,
              cp: dir.cp,
              puntoEntrega: dir.punto_entrega,
            }
          }
          negocio={{ nombre: "Saskesita", sitio: "saskesitashop.com.mx" }}
        />
      </PortalImpresion>
    </>
  );
}

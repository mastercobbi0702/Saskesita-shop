import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { cookies } from "next/headers";
import Header from "@/components/tienda/Header";
import Footer from "@/components/tienda/Footer";
import {
  obtenerPedidoPublico,
  obtenerConfigCheckout,
} from "@/lib/datos/pedidos";
import { pesos } from "@/lib/formato";
import { stickerPorClave } from "@/lib/stickers";
import { enlaceWhatsApp } from "@/lib/contacto";
import Boton from "@/components/ui/Boton";
import { TicketCompra } from "@/components/tienda/TicketCompra";
import { BotonImprimirTicket } from "@/components/tienda/BotonImprimirTicket";
import { PortalImpresion } from "@/components/tienda/PortalImpresion";
import { BotonPagarMP } from "./_componentes/boton-pagar-mp";

export const metadata: Metadata = {
  title: "Pedido confirmado · Saskesita",
  // Página privada de cada pedido: fuera del índice de los buscadores.
  robots: { index: false, follow: false },
};

/** Etiqueta legible de la paquetería elegida. */
const NOMBRE_PAQUETERIA: Record<string, string> = {
  estafeta: "Estafeta",
  fedex: "FedEx",
  correos: "Correos de México",
};

/**
 * Pantalla de confirmación de pedido tras el checkout. Server Component.
 * El correo del pedido actúa de secreto: lo tomamos de la cookie del último
 * pedido (o del query `?email=`) y, si no coincide, mostramos un aviso amable.
 */
export default async function ConfirmacionPage({
  params,
  searchParams,
}: {
  params: Promise<{ numero: string }>;
  searchParams: Promise<{
    email?: string;
    status?: string;
    collection_status?: string;
  }>;
}) {
  const { numero } = await params;
  const sp = await searchParams;

  // Recuperamos el correo del pedido desde la cookie del último checkout.
  const store = await cookies();
  const crudo = store.get("saskesita_pedido")?.value;
  let emailCookie: string | null = null;
  if (crudo) {
    try {
      const o = JSON.parse(crudo);
      if (o?.numero === numero) emailCookie = o.email ?? null;
    } catch {
      // Cookie corrupta: la ignoramos y caemos al query/aviso.
    }
  }
  const email = emailCookie ?? sp.email ?? null;

  // Sin correo no podemos validar la propiedad del pedido.
  const pedido = email ? await obtenerPedidoPublico(numero, email) : null;
  const config = pedido ? await obtenerConfigCheckout() : null;
  // Enlace de WhatsApp para enviar el comprobante (null si no hay número real).
  const whatsappNumero = config?.contacto?.whatsapp ?? "";
  const whatsappHref = enlaceWhatsApp(whatsappNumero);

  return (
    <>
      <Header />

      <main id="contenido" tabIndex={-1} className="flex-1">
        {/* ─────────── Caso B: pedido no encontrado ─────────── */}
        {!pedido || !config ? (
          <div className="mx-auto max-w-[820px] px-7 py-[50px]">
            <div className="mx-auto max-w-[480px] rounded-[16px] border border-linea bg-white p-9 text-center">
              <div className="mx-auto mb-5 flex h-[120px] w-[120px] items-center justify-center">
                <Image
                  src={stickerPorClave(numero)}
                  alt=""
                  width={120}
                  height={120}
                  className="h-full w-full object-contain drop-shadow-[0_8px_16px_rgba(228,132,168,0.30)]"
                />
              </div>
              <h1 className="font-serif text-[26px] text-tinta">
                Tu pedido {numero}
              </h1>
              <p className="mt-3 text-gris">
                Para ver los detalles de tu pedido, abre el enlace que te
                enviamos por correo o escríbenos por WhatsApp.
              </p>
              <Boton href="/" className="mt-7">
                Volver al inicio
              </Boton>
            </div>
          </div>
        ) : (
          /* ─────────── Caso A: pedido encontrado ─────────── */
          <div className="mx-auto max-w-[820px] px-7 py-[50px]">
            {/* Hero */}
            <div className="text-center">
              {/* Sticker die-cut rotativo de la mascota: cambia según el pedido. */}
              <div className="mx-auto mb-5 flex h-[156px] w-[156px] items-center justify-center">
                <Image
                  src={stickerPorClave(pedido.numero)}
                  alt=""
                  width={156}
                  height={156}
                  className="h-full w-full object-contain drop-shadow-[0_10px_20px_rgba(228,132,168,0.35)]"
                />
              </div>
              <h1 className="font-serif text-[34px] text-tinta">
                ¡Gracias por tu compra!
              </h1>
              <p className="mx-auto mt-3 max-w-[520px] text-gris">
                Tu pedido <b className="text-tinta">{pedido.numero}</b> quedó
                registrado. Te enviamos un correo a {pedido.email}.
              </p>
              <p className="mt-2 text-[13px] text-gris">
                {new Date(pedido.creado_en).toLocaleDateString("es-MX", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </p>
            </div>

            {(sp.status === "approved" ||
              sp.collection_status === "approved") && (
              <div className="mt-6 rounded-[12px] border border-[#BFE3C6] bg-[#EAF6EC] p-[14px_18px] text-center text-[14px] text-verde">
                ✅ Mercado Pago aprobó tu pago. En cuanto lo confirmemos verás
                tu pedido como pagado.
              </div>
            )}

            {/* Resumen del pedido */}
            <div className="mt-9 rounded-[16px] border border-linea bg-white p-7">
              <h2 className="mb-5 font-serif text-[20px] text-tinta">
                Resumen de tu pedido
              </h2>

              {/* Lista de productos */}
              <ul className="flex flex-col gap-4">
                {pedido.items.map((item, i) => (
                  <li key={i} className="flex items-baseline gap-3">
                    <div className="flex-1">
                      <div className="text-[14.5px] font-medium text-tinta">
                        {item.producto_nombre}
                      </div>
                      {(item.variante_desc || item.es_preventa) && (
                        <div className="text-[12.5px] text-gris">
                          {item.variante_desc}
                          {item.variante_desc && item.es_preventa && " · "}
                          {item.es_preventa && (
                            <span className="text-dorado-osc">Preventa</span>
                          )}
                          {" · "}x{item.cantidad}
                        </div>
                      )}
                      {!item.variante_desc && !item.es_preventa && (
                        <div className="text-[12.5px] text-gris">
                          x{item.cantidad}
                        </div>
                      )}
                    </div>
                    <div className="text-[14.5px] text-tinta">
                      {pesos(item.precio_unitario * item.cantidad)}
                    </div>
                  </li>
                ))}
              </ul>

              {/* Divisoria */}
              <div className="my-5 h-px bg-linea" />

              {/* Totales */}
              <div className="flex flex-col gap-[10px] text-[14px] text-tinta">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span>{pesos(pedido.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Envío</span>
                  <span>
                    {pedido.envio === 0 ? (
                      <span className="text-verde">{pesos(0)} (gratis)</span>
                    ) : (
                      pesos(pedido.envio)
                    )}
                  </span>
                </div>
              </div>

              {/* Bloque de preventa: anticipo + saldo posterior */}
              {pedido.saldo_posterior > 0 && (
                <div className="mt-5 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[18px]">
                  <div className="mb-2 font-serif text-[16px] text-tinta">
                    🎎 Producto en preventa
                  </div>
                  <p className="text-[13px] text-gris">
                    Hoy pagas el anticipo y te avisaremos por correo cuando tu
                    pieza llegue para liquidar el saldo.
                  </p>
                  <div className="mt-3 flex justify-between text-[14px] text-tinta">
                    <span>Saldo posterior</span>
                    <b className="text-dorado-osc">
                      {pesos(pedido.saldo_posterior)}
                    </b>
                  </div>
                </div>
              )}

              {/* Divisoria */}
              <div className="my-5 h-px bg-linea" />

              {/* A pagar hoy */}
              <div className="flex items-baseline justify-between text-[16px] text-tinta">
                <span>A pagar hoy</span>
                <b className="font-serif text-[20px]">
                  {pesos(pedido.a_pagar_hoy)}
                </b>
              </div>
            </div>

            {/* Instrucciones de pago según el método elegido */}
            {(pedido.metodo_pago === "transferencia_manual" ||
              pedido.metodo_pago === "spei_auto") && (
              <div className="mt-6 rounded-[16px] border border-linea bg-crema p-7">
                <h2 className="mb-4 font-serif text-[18px] text-tinta">
                  Completa tu transferencia
                </h2>
                {config.datosBancarios ? (
                  <div className="flex flex-col gap-2 text-[14px] text-tinta">
                    <div className="flex justify-between">
                      <span className="text-gris">Banco</span>
                      <span>{config.datosBancarios.banco}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-gris">CLABE</span>
                      <span className="rounded-[6px] border border-linea bg-white px-3 py-1 font-mono text-[15px] tracking-[0.06em] text-tinta">
                        {config.datosBancarios.clabe}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gris">Titular</span>
                      <span>{config.datosBancarios.titular}</span>
                    </div>
                  </div>
                ) : null}
                <p className="mt-4 text-[13.5px] text-gris">
                  Realiza tu transferencia por{" "}
                  <b className="text-tinta">{pesos(pedido.a_pagar_hoy)}</b> y
                  envíanos tu comprobante por WhatsApp.
                </p>
                {whatsappHref && (
                  <Boton
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4"
                  >
                    💬 Enviar comprobante · {whatsappNumero}
                  </Boton>
                )}
              </div>
            )}

            {pedido.metodo_pago === "mercadopago" &&
              (pedido.estado === "pendiente_pago" ? (
                <div className="mt-6 rounded-[16px] border border-linea bg-crema p-7">
                  <h2 className="mb-3 font-serif text-[18px] text-tinta">
                    Completa tu pago
                  </h2>
                  <p className="mb-4 text-[13.5px] text-gris">
                    Tu pedido está apartado. Paga{" "}
                    <b className="text-tinta">{pesos(pedido.a_pagar_hoy)}</b> con
                    tarjeta, meses sin intereses u OXXO para confirmarlo.
                  </p>
                  {email ? (
                    <BotonPagarMP numero={numero} email={email} />
                  ) : (
                    <p className="text-[13px] text-gris">
                      Abre este pedido desde el enlace de tu correo para pagarlo.
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-6 rounded-[16px] border border-linea bg-crema p-7">
                  <h2 className="mb-3 font-serif text-[18px] text-tinta">
                    Pago con Mercado Pago
                  </h2>
                  <p className="text-[13.5px] text-gris">
                    Tu pago está confirmado. ¡Gracias por tu compra! 🌸
                  </p>
                </div>
              ))}

            {pedido.metodo_pago === "contra_entrega" && (
              <div className="mt-6 rounded-[16px] border border-linea bg-crema p-7">
                <h2 className="mb-3 font-serif text-[18px] text-tinta">
                  Pago contra entrega
                </h2>
                <p className="text-[13.5px] text-gris">
                  Pagarás{" "}
                  <b className="text-tinta">{pesos(pedido.a_pagar_hoy)}</b> en
                  efectivo al recibir tu pedido. (Disponible solo en Acapulco.)
                </p>
              </div>
            )}

            {/* Dirección de envío */}
            {pedido.direccion && (
              <div className="mt-6 rounded-[16px] border border-linea bg-white p-7">
                <h2 className="mb-3 font-serif text-[18px] text-tinta">
                  Enviaremos a
                </h2>
                <div className="text-[14px] text-tinta">
                  {pedido.direccion.nombre_destinatario && (
                    <p>{pedido.direccion.nombre_destinatario}</p>
                  )}
                  {pedido.direccion.calle && <p>{pedido.direccion.calle}</p>}
                  <p className="text-gris">
                    {[
                      pedido.direccion.ciudad,
                      pedido.direccion.estado,
                      pedido.direccion.cp && `CP ${pedido.direccion.cp}`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                  {pedido.direccion.punto_entrega && (
                    <p className="mt-2 text-[13px] text-gris">
                      Punto de entrega:{" "}
                      <b className="text-tinta">
                        {pedido.direccion.punto_entrega}
                      </b>
                    </p>
                  )}
                  {pedido.paqueteria && (
                    <p className="mt-2 text-[13px] text-gris">
                      Paquetería: {NOMBRE_PAQUETERIA[pedido.paqueteria]}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Botones finales */}
            <div className="mt-8 flex flex-col items-center gap-4">
              <Boton href="/catalogo">Seguir comprando</Boton>
              <BotonImprimirTicket />
              <Link
                href="/"
                className="text-[13.5px] text-gris transition-colors hover:text-tinta"
              >
                Volver al inicio
              </Link>
            </div>

            {/* Ticket imprimible/descargable: se monta en <body> con un portal y
                solo aparece al imprimir (ver TicketCompra + @media print). */}
            <PortalImpresion>
              <TicketCompra
                numero={pedido.numero}
                fechaISO={pedido.creado_en}
                email={pedido.email}
                items={pedido.items.map((it) => ({
                  nombre: it.producto_nombre,
                  variante: it.variante_desc,
                  esPreventa: it.es_preventa,
                  cantidad: it.cantidad,
                  precioUnitario: it.precio_unitario,
                }))}
                subtotal={pedido.subtotal}
                envio={pedido.envio}
                saldoPosterior={pedido.saldo_posterior}
                montoFinal={{ label: "A pagar hoy", monto: pedido.a_pagar_hoy }}
                metodoPago={pedido.metodo_pago}
                paqueteria={pedido.paqueteria}
                direccion={
                  pedido.direccion && {
                    nombre: pedido.direccion.nombre_destinatario,
                    calle: pedido.direccion.calle,
                    ciudad: pedido.direccion.ciudad,
                    estado: pedido.direccion.estado,
                    cp: pedido.direccion.cp,
                    puntoEntrega: pedido.direccion.punto_entrega,
                  }
                }
                negocio={{
                  nombre: "Saskesita",
                  sitio: "saskesitashop.com.mx",
                  whatsapp: whatsappNumero || undefined,
                }}
              />
            </PortalImpresion>
          </div>
        )}
      </main>

      <Footer />
    </>
  );
}

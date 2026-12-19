import { QuienTeVende } from "@/components/legal/QuienTeVende";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { SITIO } from "@/lib/legales/datos-legales";
import type { MiPedido } from "@/lib/mi-pedido/tipos";
import { nombrePaqueteria } from "@/lib/rastreo";

/**
 * Ticket de compra IMPRIMIBLE / DESCARGABLE de «Mi pedido» (no fiscal; spec §4
 * y A.5, LFPC 12 y 52). También para invitadas.
 *
 * Se renderiza oculto en pantalla (`#ticket-imprimible { display:none }` en
 * globals.css) y, vía `PortalImpresion`, se monta como hijo directo de <body>.
 * Al imprimir, `@media print` oculta el resto y muestra solo el ticket.
 *
 * Lleva «Quién te vende», número, fecha, renglones (con detalles del empaque,
 * LFPC 39), totales, forma de pago, dirección PARCIAL (sin calle: también se
 * imprime por enlace) y la versión de los términos aceptados.
 */
const FUENTE_TITULO = "var(--font-titulo), system-ui, sans-serif";
const FUENTE_TEXTO = "var(--font-texto), system-ui, -apple-system, sans-serif";

const NOMBRE_METODO: Record<string, string> = {
  mercadopago: "Mercado Pago",
  spei_auto: "Transferencia SPEI",
  transferencia_manual: "Transferencia bancaria",
  contra_entrega: "Pago contra entrega (efectivo)",
};

const fechaLarga = (iso: string) =>
  formatearInstante(iso, { day: "numeric", month: "long", year: "numeric" });

/**
 * B2 T10 (A/H14; T&C 3.8): la misma URL que el correo de pedido recibido. Va
 * completa como texto porque el ticket se imprime.
 */
const enlaceTerminos = (version: string) => `${SITIO}/legal/terminos?v=${encodeURIComponent(version)}`;

export function TicketCompra({ mi, config }: { mi: MiPedido; config: ConfigCheckout }) {
  const t = mi.totales;
  const e = mi.envio;
  const lineaDireccion = [e.colonia, e.ciudad, e.cp && `CP ${e.cp}`].filter(Boolean).join(", ");
  const nombre = config.proveedor?.nombre_comercial ?? "Saskesita";
  const filas: [string, string][] = [
    ["Subtotal", pesos(t.subtotal)],
    ...(t.descuento > 0 ? [["Descuento", `−${pesos(t.descuento)}`] as [string, string]] : []),
    ["Envío", t.envio === 0 ? "Gratis" : pesos(t.envio)],
    ...(t.saldo_aplicado > 0 ? [["Saldo a favor aplicado", `−${pesos(t.saldo_aplicado)}`] as [string, string]] : []),
    ["Pagado", pesos(t.pagado)],
  ];

  return (
    <div
      id="ticket-imprimible"
      style={{ fontFamily: FUENTE_TEXTO }}
      className="mx-auto max-w-[580px] text-[13px] text-tinta"
    >
      <div className="flex items-end justify-between rounded-t-[12px] bg-rosa-vivo px-6 py-4 text-white">
        <div>
          <div style={{ fontFamily: FUENTE_TITULO }} className="text-[24px] font-bold leading-none">
            {nombre}
          </div>
          <div className="mt-1 text-[11px] opacity-90">saskesitashop.com.mx</div>
        </div>
        <div className="text-right">
          <div style={{ fontFamily: FUENTE_TITULO }} className="text-[15px] font-semibold">
            Ticket de compra
          </div>
          <div className="text-[10.5px] opacity-90">No es comprobante fiscal</div>
        </div>
      </div>

      <div className="rounded-b-[12px] border border-t-0 border-linea px-6 py-5">
        <QuienTeVende config={config} className="mb-3 text-[11.5px] text-gris" />
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12px]">
          <span>
            Pedido: <b>{mi.numero}</b>
          </span>
          <span>Fecha: {fechaLarga(mi.creado_en)}</span>
        </div>

        <table className="mt-4 w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="bg-rosa-suave text-left text-tinta">
              <th className="rounded-l-[6px] px-2 py-2 font-semibold">Producto</th>
              <th className="px-2 py-2 text-center font-semibold">Cant</th>
              <th className="px-2 py-2 text-right font-semibold">P. unit</th>
              <th className="rounded-r-[6px] px-2 py-2 text-right font-semibold">Importe</th>
            </tr>
          </thead>
          <tbody>
            {mi.renglones.map((r) => (
              <tr key={r.id} className="border-b border-linea align-top">
                <td className="px-2 py-2">
                  {r.producto_nombre}
                  {(r.variante_desc || r.es_preventa || r.detalles_empaque || r.cancelado_en) && (
                    <div className="text-[11px] text-gris">
                      {[
                        r.variante_desc,
                        r.es_preventa ? "Preventa" : null,
                        r.detalles_empaque ? `Empaque: ${r.detalles_empaque}` : null,
                        r.cancelado_en ? "Cancelada" : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}
                </td>
                <td className="px-2 py-2 text-center">{r.cantidad}</td>
                <td className="px-2 py-2 text-right">{pesos(r.precio_unitario)}</td>
                <td className="px-2 py-2 text-right">{pesos(r.precio_unitario * r.cantidad)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="ml-auto mt-4 w-[270px] text-[12.5px]">
          {filas.map(([etiqueta, valor]) => (
            <div key={etiqueta} className="flex justify-between py-0.5">
              <span className="text-gris">{etiqueta}</span>
              <span>{valor}</span>
            </div>
          ))}
          <div className="mt-1.5 flex items-center justify-between rounded-[8px] bg-rosa-suave px-3 py-2 text-[14px] font-bold text-tinta">
            <span>Total</span>
            <span>{pesos(t.total)}</span>
          </div>
        </div>

        <div className="mt-4 border-t border-linea pt-3 text-[12px]">
          {mi.metodo_pago ? (
            <div>
              <span className="text-gris">Forma de pago: </span>
              {NOMBRE_METODO[mi.metodo_pago] ?? mi.metodo_pago}
            </div>
          ) : null}
          <div className="mt-2">
            <div className="text-gris">Enviar a:</div>
            {e.destinatario ? <div>{e.destinatario}</div> : null}
            {lineaDireccion ? <div>{lineaDireccion}</div> : null}
            {e.punto_entrega ? <div>Punto de entrega: {e.punto_entrega}</div> : null}
            {e.paqueteria ? <div className="text-gris">Paquetería: {nombrePaqueteria(e.paqueteria)}</div> : null}
          </div>
          {mi.terminos.version ? (
            <div className="mt-2 text-gris">
              Términos aceptados: versión {mi.terminos.version}
              {mi.terminos.publicado_en ? ` del ${fechaLarga(mi.terminos.publicado_en)}` : ""} (
              <a href={enlaceTerminos(mi.terminos.version)}>{enlaceTerminos(mi.terminos.version)}</a>)
              {mi.terminos.aceptados_en ? `, aceptados el ${fechaLarga(mi.terminos.aceptados_en)}` : ""}
            </div>
          ) : null}
          {config.pedidoConfiableActivo ? (
            <div className="mt-1 text-gris">Por ahora la tienda no emite factura (CFDI).</div>
          ) : null}
        </div>

        <div className="mt-5 border-t border-linea pt-3 text-center text-[12px]">
          <div style={{ fontFamily: FUENTE_TITULO }} className="text-[15px] font-semibold text-rosa-vivo">
            ¡Gracias por tu compra!
          </div>
          <div className="mt-1 text-gris">
            saskesitashop.com.mx
            {config.contacto?.whatsapp ? ` · WhatsApp ${config.contacto.whatsapp}` : ""}
          </div>
        </div>
      </div>
    </div>
  );
}

import { pesos } from "@/lib/formato";

/**
 * Ticket de compra IMPRIMIBLE / DESCARGABLE (no fiscal).
 *
 * Se renderiza oculto en pantalla (`#ticket-imprimible { display:none }` en
 * globals.css) y, vía `PortalImpresion`, se monta como hijo directo de <body>.
 * Al imprimir, el bloque `@media print` oculta el resto del <body>, muestra solo
 * el ticket y activa `print-color-adjust: exact` para que SÍ se impriman los
 * colores de marca (los navegadores los omiten por defecto). Con `window.print()`
 * el usuario imprime o "Guarda como PDF".
 *
 * Tipografías: se fijan con `style` (var(--font-…) + system-ui de respaldo) para
 * que, si la fuente de marca no se incrusta al imprimir, caiga a una sans limpia
 * y NUNCA a la serif por defecto del navegador.
 *
 * Props NORMALIZADAS: las dos páginas que lo usan (confirmación pública y detalle
 * de pedido de la cuenta) mapean sus campos a esta interfaz común. El monto final
 * se pasa explícito (`montoFinal`) para no desincronizarse del importe que ya
 * muestra cada página.
 */

const FUENTE_TITULO = "var(--font-titulo), system-ui, sans-serif";
const FUENTE_TEXTO = "var(--font-texto), system-ui, -apple-system, sans-serif";

type ItemTicket = {
  nombre: string;
  variante?: string | null;
  esPreventa?: boolean;
  cantidad: number;
  precioUnitario: number;
};

type DireccionTicket = {
  nombre?: string | null;
  calle?: string | null;
  ciudad?: string | null;
  estado?: string | null;
  cp?: string | null;
  /** Punto de entrega personal en Acapulco (T&C E); solo contra entrega. */
  puntoEntrega?: string | null;
} | null;

const NOMBRE_METODO: Record<string, string> = {
  mercadopago: "Mercado Pago (tarjeta / MSI / OXXO)",
  spei_auto: "Transferencia SPEI",
  transferencia_manual: "Transferencia bancaria",
  contra_entrega: "Pago contra entrega",
};

const NOMBRE_PAQUETERIA: Record<string, string> = {
  estafeta: "Estafeta",
  fedex: "FedEx",
  correos: "Correos de México",
};

export function TicketCompra({
  numero,
  fechaISO,
  email,
  items,
  subtotal,
  envio,
  saldoPosterior,
  montoFinal,
  metodoPago,
  paqueteria,
  direccion,
  negocio,
}: {
  numero: string;
  fechaISO: string;
  email?: string | null;
  items: ItemTicket[];
  subtotal: number;
  envio: number;
  saldoPosterior?: number;
  montoFinal: { label: string; monto: number };
  metodoPago?: string | null;
  paqueteria?: string | null;
  direccion?: DireccionTicket;
  negocio: { nombre: string; sitio: string; whatsapp?: string };
}) {
  const fecha = new Date(fechaISO).toLocaleDateString("es-MX", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const haySaldo = (saldoPosterior ?? 0) > 0;
  const lineaCiudad = direccion
    ? [direccion.ciudad, direccion.estado, direccion.cp && `CP ${direccion.cp}`]
        .filter(Boolean)
        .join(", ")
    : "";

  return (
    <div
      id="ticket-imprimible"
      style={{ fontFamily: FUENTE_TEXTO }}
      className="mx-auto max-w-[580px] text-[13px] text-tinta"
    >
      {/* Encabezado de marca (barra rosa) */}
      <div className="flex items-end justify-between rounded-t-[12px] bg-rosa-vivo px-6 py-4 text-white">
        <div>
          <div
            style={{ fontFamily: FUENTE_TITULO }}
            className="text-[24px] font-bold leading-none"
          >
            {negocio.nombre}
          </div>
          <div className="mt-1 text-[11px] opacity-90">{negocio.sitio}</div>
        </div>
        <div className="text-right">
          <div
            style={{ fontFamily: FUENTE_TITULO }}
            className="text-[15px] font-semibold"
          >
            Ticket de compra
          </div>
          <div className="text-[10.5px] opacity-90">
            No es comprobante fiscal
          </div>
        </div>
      </div>

      {/* Cuerpo */}
      <div className="rounded-b-[12px] border border-t-0 border-linea px-6 py-5">
        {/* Datos del pedido */}
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12px]">
          <span>
            Pedido: <b>{numero}</b>
          </span>
          <span>Fecha: {fecha}</span>
          {email ? <span>Cliente: {email}</span> : null}
        </div>

        {/* Artículos */}
        <table className="mt-4 w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="bg-rosa-suave text-left text-tinta">
              <th className="rounded-l-[6px] px-2 py-2 font-semibold">
                Producto
              </th>
              <th className="px-2 py-2 text-center font-semibold">Cant</th>
              <th className="px-2 py-2 text-right font-semibold">P. unit</th>
              <th className="rounded-r-[6px] px-2 py-2 text-right font-semibold">
                Importe
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={i} className="border-b border-linea align-top">
                <td className="px-2 py-2">
                  {it.nombre}
                  {(it.variante || it.esPreventa) && (
                    <div className="text-[11px] text-gris">
                      {it.variante}
                      {it.variante && it.esPreventa ? " · " : ""}
                      {it.esPreventa ? "Preventa" : ""}
                    </div>
                  )}
                </td>
                <td className="px-2 py-2 text-center">{it.cantidad}</td>
                <td className="px-2 py-2 text-right">
                  {pesos(it.precioUnitario)}
                </td>
                <td className="px-2 py-2 text-right">
                  {pesos(it.precioUnitario * it.cantidad)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totales */}
        <div className="ml-auto mt-4 w-[270px] text-[12.5px]">
          <div className="flex justify-between py-0.5">
            <span className="text-gris">Subtotal</span>
            <span>{pesos(subtotal)}</span>
          </div>
          <div className="flex justify-between py-0.5">
            <span className="text-gris">Envío</span>
            <span>{envio === 0 ? "Gratis" : pesos(envio)}</span>
          </div>
          {haySaldo ? (
            <div className="flex justify-between py-0.5">
              <span className="text-gris">Saldo por liquidar</span>
              <span>{pesos(saldoPosterior ?? 0)}</span>
            </div>
          ) : null}
          <div className="mt-1.5 flex items-center justify-between rounded-[8px] bg-rosa-suave px-3 py-2 text-[14px] font-bold text-tinta">
            <span>{montoFinal.label}</span>
            <span>{pesos(montoFinal.monto)}</span>
          </div>
        </div>

        {/* Pago y envío */}
        <div className="mt-4 border-t border-linea pt-3 text-[12px]">
          {metodoPago ? (
            <div>
              <span className="text-gris">Método de pago: </span>
              {NOMBRE_METODO[metodoPago] ?? metodoPago}
            </div>
          ) : null}
          {direccion ? (
            <div className="mt-2">
              <div className="text-gris">Enviar a:</div>
              {direccion.nombre ? <div>{direccion.nombre}</div> : null}
              {direccion.calle ? <div>{direccion.calle}</div> : null}
              {lineaCiudad ? <div>{lineaCiudad}</div> : null}
              {direccion.puntoEntrega ? (
                <div>Punto de entrega: {direccion.puntoEntrega}</div>
              ) : null}
              {paqueteria ? (
                <div className="text-gris">
                  Paquetería: {NOMBRE_PAQUETERIA[paqueteria] ?? paqueteria}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Pie */}
        <div className="mt-5 border-t border-linea pt-3 text-center text-[12px]">
          <div
            style={{ fontFamily: FUENTE_TITULO }}
            className="text-[15px] font-semibold text-rosa-vivo"
          >
            ¡Gracias por tu compra! 🎀
          </div>
          <div className="mt-1 text-gris">
            {negocio.sitio}
            {negocio.whatsapp ? ` · WhatsApp ${negocio.whatsapp}` : ""}
          </div>
        </div>
      </div>
    </div>
  );
}

import { pesos } from "@/lib/formato";

/**
 * Ticket de compra IMPRIMIBLE / DESCARGABLE (no fiscal).
 *
 * Se renderiza oculto en pantalla (`#ticket-imprimible { display:none }` en
 * globals.css) y, vía `PortalImpresion`, se monta como hijo directo de <body>.
 * Al imprimir, el bloque `@media print` oculta el resto del <body> y deja solo
 * el ticket, que fluye desde arriba (pagina bien si hay muchos artículos). Con
 * `window.print()` (ver `BotonImprimirTicket`) el usuario imprime o "Guarda como
 * PDF", así que cubrimos imprimir y descargar sin librerías de PDF.
 *
 * Props NORMALIZADAS: las dos páginas que lo usan (confirmación pública y
 * detalle de pedido de la cuenta) tienen formas de datos distintas, así que cada
 * una mapea sus campos a esta interfaz común. El monto final se pasa explícito
 * (`montoFinal`) en vez de recalcularlo, para no desincronizarse del importe que
 * ya muestra cada página (que puede incluir saldo a favor / anticipo).
 *
 * Estilo PRINT-SAFE: texto oscuro + bordes, sin rellenos de color (los
 * navegadores no imprimen fondos por defecto), para que el ticket salga legible.
 */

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
  /** Solo preventa: saldo que queda por liquidar (se muestra si > 0). */
  saldoPosterior?: number;
  /** Importe destacado al pie. La página lo provee para no recalcular: en
   *  confirmación es "A pagar hoy"; en la cuenta es el "Total" del pedido. */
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
      className="mx-auto max-w-[560px] text-[13px] text-tinta"
    >
      {/* Encabezado de marca */}
      <div className="flex items-start justify-between border-b-2 border-tinta pb-3">
        <div>
          <div className="font-serif text-[22px] font-semibold">
            {negocio.nombre}
          </div>
          <div className="text-[11px] text-gris">{negocio.sitio}</div>
        </div>
        <div className="text-right">
          <div className="font-serif text-[15px]">Ticket de compra</div>
          <div className="text-[11px] text-gris">No es comprobante fiscal</div>
        </div>
      </div>

      {/* Datos del pedido */}
      <div className="mt-3 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[12px]">
        <span>
          Pedido: <b>{numero}</b>
        </span>
        <span>Fecha: {fecha}</span>
        {email ? <span>Cliente: {email}</span> : null}
      </div>

      {/* Artículos */}
      <table className="mt-4 w-full border-collapse text-[12.5px]">
        <thead>
          <tr className="border-b border-tinta text-left">
            <th className="py-1 pr-2 font-semibold">Producto</th>
            <th className="px-2 py-1 text-center font-semibold">Cant</th>
            <th className="px-2 py-1 text-right font-semibold">P. unit</th>
            <th className="py-1 pl-2 text-right font-semibold">Importe</th>
          </tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i} className="border-b border-linea align-top">
              <td className="py-1.5 pr-2">
                {it.nombre}
                {(it.variante || it.esPreventa) && (
                  <div className="text-[11px] text-gris">
                    {it.variante}
                    {it.variante && it.esPreventa ? " · " : ""}
                    {it.esPreventa ? "Preventa" : ""}
                  </div>
                )}
              </td>
              <td className="px-2 py-1.5 text-center">{it.cantidad}</td>
              <td className="px-2 py-1.5 text-right">
                {pesos(it.precioUnitario)}
              </td>
              <td className="py-1.5 pl-2 text-right">
                {pesos(it.precioUnitario * it.cantidad)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totales */}
      <div className="ml-auto mt-3 w-[260px] text-[12.5px]">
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
        <div className="mt-1 flex justify-between border-t border-tinta pt-1.5 text-[14px] font-semibold">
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
            {paqueteria ? (
              <div className="text-gris">
                Paquetería: {NOMBRE_PAQUETERIA[paqueteria] ?? paqueteria}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Pie */}
      <div className="mt-4 border-t border-tinta pt-3 text-center text-[12px]">
        <div className="font-serif text-[14px]">¡Gracias por tu compra! 🎀</div>
        <div className="mt-1 text-gris">
          {negocio.sitio}
          {negocio.whatsapp ? ` · WhatsApp ${negocio.whatsapp}` : ""}
        </div>
      </div>
    </div>
  );
}

import { BotonImprimirTicket } from "@/components/tienda/BotonImprimirTicket";
import FondoRespira from "@/components/tienda/FondoRespira";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import { PortalImpresion } from "@/components/tienda/PortalImpresion";
import { TicketCompra } from "@/components/tienda/TicketCompra";
import type { ConfigCheckout } from "@/lib/datos/config-publica";
import { formatearInstante } from "@/lib/fechas";
import { pesos } from "@/lib/formato";
import { presentacionEstado } from "@/lib/mi-pedido/estado-pedido";
import { lineaDeTiempo } from "@/lib/mi-pedido/linea-tiempo";
import { momentoDePaso } from "@/lib/mi-pedido/momento";
import { faltanteDe, porPagarAhora } from "@/lib/mi-pedido/reglas";
import type { MiPedido } from "@/lib/mi-pedido/tipos";
import { fechaDia, mesAnio } from "@/lib/plazos/formato";
import { nombrePaqueteria } from "@/lib/rastreo";
import { LineaTiempo } from "./LineaTiempo";
import { AvisoMensajesPedido, SeccionMensajesPedido } from "@/components/chat/SeccionMensajesPedido";
import type { ChatDeMiPedido } from "@/lib/chat/tipos";
import { LoQueSigue } from "./LoQueSigue";
import { SeguridadEnlace } from "./SeguridadEnlace";

/**
 * «Mi pedido» (spec §4): la misma vista para el enlace privado y la cuenta.
 * Todo viene de `mi_pedido` (sin id del pago; por enlace, sin calle).
 */
const METODO: Record<string, string> = {
  mercadopago: "Mercado Pago",
  spei_auto: "Transferencia SPEI",
  transferencia_manual: "Transferencia bancaria",
  contra_entrega: "Pago contra entrega (efectivo)",
};
const SECCION = "overflow-hidden rounded-[16px] border border-linea bg-white";
const CABEZA = "border-b border-linea bg-crema px-6 py-4 font-serif text-[18px] text-tinta";

export function VistaMiPedido({
  mi,
  config,
  contexto,
  haySesion,
  pago = null,
  chat = null,
  borrador = null,
}: {
  mi: MiPedido;
  config: ConfigCheckout;
  contexto: "enlace" | "cuenta";
  haySesion: boolean;
  /** Hueco para el bloque de Mercado Pago que monta 3h antes de «Lo que sigue». */
  pago?: React.ReactNode;
  /** Lo que leyó `leerChatClienta` (solo el enlace); nulo si no se leyó o falló. */
  chat?: ChatDeMiPedido | null;
  /** El texto con que empieza la caja (`textoBorrador` de `?escribir=`). */
  borrador?: string | null;
}) {
  // Contrato 5.9: a dónde escribir un mensaje. Nulo deja «Mi pedido» con WhatsApp, como hoy (diseño 4.4 y 13.2).
  // En el enlace es `${rutaPedido(mi.numero)}#mensajes`, armado aquí: cookie.ts es server-only.
  const hrefCuenta = `/cuenta/mensajes?pedido=${encodeURIComponent(mi.numero)}`;
  const ctxChat: { href: string } | null = !config.pedidoConfiableActivo
    ? null
    : contexto === "cuenta"
      ? { href: hrefCuenta }
      : chat === null
        ? null
        : "enCuenta" in chat
          ? { href: hrefCuenta }
          : { href: `/pedido/${encodeURIComponent(mi.numero)}#mensajes` };
  const paginaChat = ctxChat && contexto === "enlace" && chat && !("enCuenta" in chat) ? chat : null;
  const estado = presentacionEstado(mi.estado, mi.paso);
  const momento = momentoDePaso(mi);
  const t = mi.totales;
  const e = mi.envio;
  const saldoPreventa = mi.renglones
    .filter((r) => r.es_preventa && !r.cancelado_en)
    .reduce((a, r) => a + r.saldo_monto, 0);
  // B3-bis T23: con el saldo ya por liquidar (el pago vigente es el saldo), no es «posterior»: va
  // en «Por pagar ahora» (y en «¡Llegó! Liquida…»); repetirlo aquí lo contaría dos veces.
  const preventaPorLiquidar =
    saldoPreventa > 0 &&
    ["pendiente_pago", "por_validar", "preventa_anticipo"].includes(mi.estado) &&
    mi.pago?.concepto !== "saldo";
  // `por_pagar_ahora` trae el monto del pago vigente también con el comprobante en
  // revisión y en contra entrega: ahí a la clienta no le falta pagar nada (F12).
  const faltaPagar =
    t.por_pagar_ahora > 0 &&
    !!mi.pago &&
    mi.estado !== "cancelado" &&
    mi.pago.ronda.length === 0 &&
    mi.pago.tipo !== "contra_entrega";
  // B3-bis T23: con dinero de menos, lo que ya llegó y falta confirmar va en su renglón para que la
  // suma cuadre: Total = Pagado + Recibido, por confirmar + Por pagar ahora (+ Saldo posterior).
  const faltante = mi.pago ? faltanteDe(mi.pago) : 0;
  const porConfirmar = faltaPagar && mi.pago && faltante > 0 ? mi.pago.monto - faltante : 0;
  const filas: [string, string][] = [
    ["Subtotal", pesos(t.subtotal)],
    ...(t.descuento > 0 ? [["Descuento", `−${pesos(t.descuento)}`] as [string, string]] : []),
    ["Envío", t.envio > 0 ? pesos(t.envio) : "Gratis"],
    ...(t.saldo_aplicado > 0 ? [["Saldo a favor aplicado", `−${pesos(t.saldo_aplicado)}`] as [string, string]] : []),
  ];

  return (
    <div className={contexto === "enlace" ? "mx-auto max-w-[820px] px-4 py-10 sm:px-7" : ""}>
      {paginaChat ? <AvisoMensajesPedido pagina={paginaChat} /> : null}
      {/* Encabezado con fondo que respira y la mascota del paso (Sección 3 §3 y §5).
          Superficie rosa-suave: las manchas son luces (blancas, ver globals.css) y sobre el
          crema casi no se verían; el contraste del texto de encima lo vigila movimiento-css.test.ts. */}
      <div className="relative mb-6 overflow-hidden rounded-[16px] border border-linea bg-rosa-suave px-5 py-4">
        <FondoRespira />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {momento ? (
              <span className="relative block h-[72px] w-[72px] shrink-0">
                <MascotaTrasCarga
                  momento={momento}
                  tamano={72}
                  chispas={momento === "celebrando"}
                  className="inset-0"
                />
              </span>
            ) : null}
            <div>
              <h1 className="font-serif text-[30px] font-medium italic text-tinta">Pedido #{mi.numero}</h1>
              <p className="mt-0.5 text-sm text-gris">
                Realizado el {formatearInstante(mi.creado_en, { day: "numeric", month: "long", year: "numeric" })}
              </p>
            </div>
          </div>
          <span className={`inline-flex items-center gap-[6px] rounded-full border px-[14px] py-[7px] text-[11.5px] uppercase tracking-[0.08em] ${estado.clases}`}>
            <span className="h-[7px] w-[7px] rounded-full bg-current" aria-hidden />
            {estado.etiqueta}
          </span>
        </div>
      </div>

      <div className="mb-[22px] flex justify-end">
        <BotonImprimirTicket className="bg-white" />
      </div>

      <LineaTiempo
        pasos={lineaDeTiempo(mi)}
        nota={mi.tipo === "mixto" ? "Pedido mixto: se envía completo cuando llegue la preventa." : null}
      />

      {pago}

      <LoQueSigue
        mi={mi}
        ctx={{
          activo: config.pedidoConfiableActivo,
          whatsapp: config.contacto?.whatsapp ?? null,
          graciaDias: config.plazosPublicos?.gracia_liquidar_dias ?? 3,
          haySesion,
          consentimientoClabe: config.consentimientoExpresoClabe === true,
          chat: ctxChat,
        }}
      />

      {ctxChat && contexto === "enlace" && chat ? (
        <SeccionMensajesPedido numero={mi.numero} chat={chat} borrador={borrador} horario={config.horario} />
      ) : null}
      {ctxChat && contexto === "cuenta" ? (
        <p className="mb-[22px]">
          <a
            href={ctxChat.href}
            className="inline-flex items-center gap-2 rounded-full border border-rosa-vivo bg-white px-5 py-[10px] text-[13px] font-semibold text-tinta hover:bg-rosa-suave"
          >
            Escríbenos sobre este pedido
          </a>
        </p>
      ) : null}
      <section className={`mb-[22px] ${SECCION}`}>
        <h2 className={CABEZA}>Artículos</h2>
        <ul>
          {mi.renglones.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-linea px-6 py-[18px] last:border-b-0">
              <div className="min-w-0">
                <div className="font-serif text-[16px] text-tinta">{r.producto_nombre}</div>
                {r.variante_desc ? <div className="mt-0.5 text-[13px] text-gris">{r.variante_desc}</div> : null}
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-gris">
                  <span>Cantidad: {r.cantidad}</span>
                  {r.es_preventa ? (
                    <span className="rounded-full border border-rosa-vivo px-[9px] py-[2px] text-[10.5px] uppercase tracking-[0.08em] text-rosa-vivo">
                      Preventa
                    </span>
                  ) : null}
                  {r.cancelado_en ? <span className="text-rojo">Cancelada</span> : null}
                </div>
                {r.es_preventa && r.llegada_prometida && !r.llegada_registrada_en ? (
                  <div className="mt-1 text-[12.5px] text-gris">
                    Fecha estimada: {mesAnio(r.llegada_prometida)}
                    {config.pedidoConfiableActivo ? ` (contamos los 90 días desde el ${fechaDia(r.llegada_prometida)})` : ""}
                  </div>
                ) : null}
                {r.detalles_empaque ? (
                  <div className="mt-1 text-[12.5px] text-gris">Empaque: {r.detalles_empaque}</div>
                ) : null}
              </div>
              <div className="font-serif text-[15px] text-tinta">{pesos(r.precio_unitario * r.cantidad)}</div>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-[22px] md:grid-cols-2">
        <section className={SECCION}>
          <h2 className={CABEZA}>Resumen</h2>
          <dl className="px-6 py-5 text-[14px]">
            {filas.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between py-1.5">
                <dt className="text-gris">{k}</dt>
                <dd className="font-serif text-tinta">{v}</dd>
              </div>
            ))}
            <div className="mt-2 flex items-center justify-between border-t border-linea pt-3">
              <dt className="font-serif text-[16px] text-tinta">Total</dt>
              <dd className="font-serif text-[18px] text-tinta">{pesos(t.total)}</dd>
            </div>
            <div className="flex items-center justify-between py-1.5">
              <dt className="text-gris">Pagado</dt>
              <dd className="font-serif text-tinta">{pesos(t.pagado)}</dd>
            </div>
            {porConfirmar > 0 ? (
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-gris">Recibido, por confirmar</dt>
                <dd className="font-serif text-tinta">{pesos(porConfirmar)}</dd>
              </div>
            ) : null}
            {faltaPagar ? (
              <div className="flex items-center justify-between py-1.5">
                <dt className="text-gris">Por pagar ahora</dt>
                {/* B3-bis T22: con dinero de menos, lo mismo que pide «Lo que sigue» (solo lo que falta). */}
                <dd className="font-serif text-tinta">{pesos(mi.pago ? porPagarAhora(mi.pago) : t.por_pagar_ahora)}</dd>
              </div>
            ) : null}
            <div className="mt-4 flex flex-wrap gap-x-1 border-t border-linea pt-3 text-[13px]">
              <dt className="text-gris">Método de pago:</dt>
              <dd className="text-tinta">{mi.metodo_pago ? (METODO[mi.metodo_pago] ?? mi.metodo_pago) : "Por definir"}</dd>
            </div>
          </dl>
          {preventaPorLiquidar ? (
            <div className="mx-6 mb-5 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-4">
              <div className="font-serif text-[15px] text-tinta">Producto en preventa</div>
              <div className="mt-1 flex justify-between text-[13.5px] text-tinta">
                <span>Saldo posterior</span>
                <b>{pesos(saldoPreventa)}</b>
              </div>
            </div>
          ) : null}
        </section>

        <section className={SECCION}>
          <h2 className={CABEZA}>Dirección de envío</h2>
          <address className="px-6 py-5 text-[14px] not-italic leading-relaxed text-tinta">
            {e.destinatario ? <div className="font-serif text-[15px]">{e.destinatario}</div> : null}
            {e.calle ? <div className="text-gris">{e.calle}</div> : null}
            {e.colonia ? <div className="text-gris">{e.colonia}</div> : null}
            <div className="text-gris">{[e.ciudad, e.cp && `CP ${e.cp}`].filter(Boolean).join(" · ")}</div>
            {e.punto_entrega ? (
              <div className="mt-1 text-gris">
                Punto de entrega: <span className="text-tinta">{e.punto_entrega}</span>
              </div>
            ) : null}
            {e.paqueteria ? <div className="mt-1 text-gris">Paquetería: {nombrePaqueteria(e.paqueteria)}</div> : null}
          </address>
        </section>
      </div>

      {contexto === "enlace" ? (
        <SeguridadEnlace numero={mi.numero} activo={config.pedidoConfiableActivo} porSesion={mi.por_sesion} />
      ) : null}

      <PortalImpresion>
        <TicketCompra mi={mi} config={config} />
      </PortalImpresion>
    </div>
  );
}

import { BotonPagarMP } from "@/app/(tienda)/pedido/[numero]/_componentes/boton-pagar-mp";
import BotonRastreo from "@/components/tienda/BotonRastreo";
import { AvisoSimplificado } from "@/components/legal/AvisoSimplificado";
import { hrefConBorrador } from "@/lib/chat/reglas";
import { enlaceWhatsApp } from "@/lib/contacto";
import { pesos } from "@/lib/formato";
import { ENVIOS_DEL_CAMBIO } from "@/lib/legales/textos-checkout";
import type { MiPedido, PagoMiPedido, PasoMiPedido, ReposicionMiPedido } from "@/lib/mi-pedido/tipos";
import {
  elegirCierraReactivar,
  esSaldoDePreventaCaida,
  faltanteDe,
  haVencido,
  ofreceMixto,
  porPagarAhora,
  SALDO_CAIDO_EN_REVISION,
  saldoSinSubida,
} from "@/lib/mi-pedido/reglas";
import { formatearInstante } from "@/lib/fechas";
import { fechaHoraCentro, masDias } from "@/lib/plazos/formato";
import { nombrePaqueteria } from "@/lib/rastreo";
import { puedeCambiarASaldo } from "@/lib/reembolsos/presentacion";
import BotonCopiar from "./BotonCopiar";
import { CambiarASaldo } from "./CambiarASaldo";
import { CancelarCompra } from "./CancelarCompra";
import { EleccionCompensacion } from "./EleccionCompensacion";
import { MixtoAtrasado } from "./MixtoAtrasado";
import { SubirComprobante } from "./SubirComprobante";

/**
 * Tarjeta «Lo que sigue» (spec §4): una frase con el paso y, según el caso,
 * los datos para pagar y la subida, el comprobante en revisión, el rechazo, la
 * guía, la elección de compensación, cambiar un reembolso por transferir a saldo a favor (B4 T7),
 * cancelar o devolver y el mixto atrasado.
 * Server Component: solo las piezas interactivas son de cliente.
 */
export interface ContextoMiPedido {
  activo: boolean;
  whatsapp: string | null;
  graciaDias: number;
  haySesion: boolean;
  /** Casilla de consentimiento expreso de la CLABE (bandera legal; false por omisión). */
  consentimientoClabe?: boolean;
  /** Con la tienda encendida y el chat leído: a dónde escribir un mensaje. Nulo: WhatsApp, como hoy (diseño 13.2). */
  chat?: { href: string } | null;
}

/** Diseño 13.2: con el chat, el paso del pago no aceptado invita a escribir un mensaje; sin él, `TEXTO_PASO`, como hoy. */
const PAGO_NO_ACEPTADO_CON_CHAT = "No pudimos aceptar tu pago. Escríbenos un mensaje y lo resolvemos contigo.";

/**
 * Diseño 13.2: «Escribir un mensaje» a la conversación de este pedido, en la misma pestaña. Sin el chat (tienda
 * apagada o la lectura falló), «Escribir por WhatsApp» como hoy; sin un WhatsApp real, nada.
 */
function EnlaceEscribir({ chat, wa }: { chat: ContextoMiPedido["chat"]; wa: string | null }) {
  if (chat)
    return (
      <a href={chat.href} className="underline">
        Escribir un mensaje
      </a>
    );
  return wa ? (
    <a href={wa} target="_blank" rel="noopener noreferrer" className="underline">
      Escribir por WhatsApp
    </a>
  ) : null;
}

const TEXTO_PASO: Record<PasoMiPedido, string> = {
  esperando_pago: "Esperamos tu pago para apartar tus piezas.",
  pago_no_aceptado: "No pudimos aceptar tu pago. Escríbenos por WhatsApp y lo resolvemos contigo.",
  comprobante_recibido: "Recibimos tu comprobante y lo estamos revisando.",
  pago_verificado: "Verificamos tu pago. Pronto preparamos tu pedido.",
  preparando: "Estamos preparando tu pedido.",
  enviado: "Tu pedido va en camino.",
  entregado: "Tu pedido fue entregado. ¡Gracias por tu compra!",
  apartado: "Tu pieza está apartada. Te avisamos por correo cuando llegue.",
  llego: "¡Llegó tu preventa! Liquida tu saldo para que la enviemos.",
  liquidar: "¡Llegó tu preventa! Liquida tu saldo para que la enviemos.",
  liquidar_vencido: "Tu plazo para liquidar venció.",
  pagas_al_recibir: "Pagas al recibir, en efectivo.",
  cancelado: "Tu pedido está cancelado.",
};

/**
 * B5 T13 (9, revisión; FX-01/12): «Te devolvimos $410.00 el 19 de diciembre de 2026.» por cada
 * devolución ya transferida (el día en hora del Centro). La bonificación no es una devolución:
 * B5-bis T16 (6) la dice aparte, «Te enviamos tu bonificación de $120.00 el 19 de diciembre de 2026.»
 * (B6 T10, 9: en efectivo, «Te entregamos tu bonificación…»).
 * Revisión de B7 T8: ya en saldo a favor, «Pasamos $550.00 a tu saldo a favor.» con lo que recibió
 * (`credito`, con su 10 % extra si lo llevaba). Elegirlo recarga la página y su tarjeta ya no sale:
 * esta línea es la confirmación que queda.
 */
function devueltoYa(c: MiPedido["compensaciones"][number]): string | null {
  if (c.estado === "credito_emitido") {
    return `Pasamos ${pesos(Number(c.credito ?? c.monto_de_pago + c.monto_de_saldo))} a tu saldo a favor.`;
  }
  if (c.estado !== "transferido") return null;
  if (c.monto_transferir == null || !c.transferido_en) return null;
  const monto = pesos(Number(c.monto_transferir));
  const dia = formatearInstante(c.transferido_en, { day: "numeric", month: "long", year: "numeric" });
  // B6 T10 (9): la bonificación entregada en efectivo (medio_devolucion, 0049) se «entrega», no se «envía».
  if (c.causa === "bonificacion") {
    return c.medio_devolucion === "efectivo"
      ? `Te entregamos tu bonificación de ${monto} el ${dia}.`
      : `Te enviamos tu bonificación de ${monto} el ${dia}.`;
  }
  return `Te devolvimos ${monto} el ${dia}.`;
}

/** «Te queda 1 intento.» / «Te quedan {n} intentos.» (D7: nunca «Te quedan 1 intentos»). */
const intentos = (n: number) => (n === 1 ? "Te queda 1 intento." : `Te quedan ${n} intentos.`);

/** «No pudimos aceptar tu comprobante: {motivo}.» Los chips del panel ya traen su punto. */
function noAceptado(motivo: string | null): string {
  const m = (motivo ?? "").trim();
  return `No pudimos aceptar tu comprobante${m ? `: ${m}${/[.!?]$/.test(m) ? "" : "."}` : "."}`;
}

const CAJA = "mt-4 rounded-[12px] border border-linea bg-crema p-5";
const TITULO = "mb-2 font-serif text-[16px] text-tinta";
const TEXTO = "text-[13.5px] text-gris";

/** Datos para transferir; CLABE, monto y concepto se copian con un toque (pieza 10, S8). */
function DatosBancarios({
  d,
  monto,
  concepto,
}: {
  d: NonNullable<MiPedido["datos_bancarios"]>;
  monto: number;
  concepto: string;
}) {
  const filas: { k: string; v: string | null; copia?: string; listo?: string }[] = [
    { k: "Banco", v: d.banco },
    { k: "CLABE", v: d.clabe, copia: d.clabe ?? undefined, listo: "¡Copiada!" },
    { k: "Titular", v: d.titular },
    { k: "Monto", v: pesos(monto), copia: monto.toFixed(2) },
    { k: "Concepto", v: concepto, copia: concepto },
  ];
  return (
    <dl className="my-3 flex flex-col gap-2 text-[14px] text-tinta">
      {filas.map(({ k, v, copia, listo }) => (
        <div key={k} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <dt className="text-gris">{k}</dt>
          <dd className="flex flex-wrap items-center gap-2">
            <span className={k === "CLABE" ? "font-mono tracking-[0.06em]" : ""}>{v ?? "—"}</span>
            {copia ? <BotonCopiar valor={copia} que={k} listo={listo} /> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Guia({
  titulo,
  paqueteria,
  guia,
}: {
  titulo: string;
  paqueteria: MiPedido["envio"]["paqueteria"];
  guia: string;
}) {
  return (
    <div className={`${CAJA} flex flex-wrap items-center justify-between gap-3`}>
      <div>
        <h3 className={TITULO}>{titulo}</h3>
        <p className={TEXTO}>
          {paqueteria ? `${nombrePaqueteria(paqueteria)} · ` : ""}Guía{" "}
          <span className="font-mono text-tinta">{guia}</span>
        </p>
      </div>
      <BotonRastreo paqueteria={paqueteria} guia={guia} />
    </div>
  );
}

/**
 * B4-bis T18 (T&C 7.3; la Ayuda): la pieza que la tienda le volvió a mandar por su reclamación
 * (0048 §13), con su guía y rastreo si ya la hay. La bonificación de la 9.4 va en su correo.
 */
function Reposicion({ r }: { r: ReposicionMiPedido }) {
  const piezas = r.piezas
    .map((p) => `${p.cantidad} × ${p.producto_nombre}${p.variante_desc ? ` · ${p.variante_desc}` : ""}`)
    .join(", ");
  return (
    <div className={CAJA} data-reposicion={r.id}>
      <h3 className={TITULO}>Te enviamos otra pieza</h3>
      <p className={TEXTO}>Por tu reclamación te enviamos sin costo: {piezas}.</p>
      {r.guia ? (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <p className={TEXTO}>
            {r.paqueteria ? `${nombrePaqueteria(r.paqueteria)} · ` : ""}Guía{" "}
            <span className="font-mono text-tinta">{r.guia}</span>
          </p>
          <BotonRastreo paqueteria={r.paqueteria} guia={r.guia} />
        </div>
      ) : (
        <p className={`${TEXTO} mt-2`}>Te mandamos la guía de rastreo en cuanto salga.</p>
      )}
      <p className={`${TEXTO} mt-2`}>{ENVIOS_DEL_CAMBIO}</p>
    </div>
  );
}

/**
 * B7 T9 (Barrido 14; T&C 5.5): la contra entrega que el proceso cancela a las 72 h no tiene
 * comprobante que subir. Dice lo mismo que su correo `cancelado_plazo` (plantillas/pago.ts): que
 * venció el apartado y, mientras duran los 7 días (`tardio_hasta`), hasta cuándo escribir.
 */
function ApartadoVencido({ mi, ctx }: { mi: MiPedido; ctx: ContextoMiPedido }) {
  const hasta = mi.cancelacion?.tardio_hasta ?? null;
  const aTiempo = hasta !== null && !haVencido(hasta);
  const wa = enlaceWhatsApp(ctx.whatsapp, `Hola, necesito ayuda con mi pedido ${mi.numero}.`);
  return (
    <div className={CAJA}>
      <h3 className={TITULO}>Venció tu apartado</h3>
      <p className={TEXTO}>
        Cancelamos tu pedido porque venció el apartado de 72 horas del pago contra entrega. Tus piezas vuelven a la
        venta.
      </p>
      {aTiempo ? (
        <p className={`${TEXTO} mt-2`}>
          {/* Diseño 13.3, fila 6: con el chat, la frase de su correo `cancelado_plazo`, letra por letra. */}
          {`Si se te pasó, escríbenos ${ctx.chat ? "un mensaje" : "por WhatsApp"} antes del ${fechaHoraCentro(hasta)}: si las piezas siguen disponibles, coordinamos la entrega.`}{" "}
          <EnlaceEscribir chat={ctx.chat} wa={wa} />
        </p>
      ) : null}
    </div>
  );
}

/** «18 de diciembre de 2026, 23:59 (hora del Centro)», como `fin` de los correos de la preventa. */
const finDelDia = (iso: string) =>
  `${formatearInstante(iso, { day: "numeric", month: "long", year: "numeric" })}, 23:59 (hora del Centro)`;

/**
 * B7-bis T1 (4; borrador legal §3.6 aviso 4, T&C 6.9): la preventa que se canceló por no liquidarse.
 * Antes solo «Tu pedido está cancelado.»; ahora el motivo y lo que dice el correo `preventa_vencida`
 * con la regla que se aplicó: con la pena, lo que no se devuelve; con la variante B, que lo pagado ya
 * está en su saldo a favor (y, sin cuenta, cómo reclamarlo). Revisión de T1: también lo que se le
 * devuelve (lo pagado de más con el tope del anticipo mínimo, el envío que ya no se presta), con
 * «elige cómo» solo mientras esa compensación espera la elección; después lo dice su tarjeta.
 * Revisión de T1 (ronda 2): con la pena levantada después («sin_pena») lo dice como el correo «Elige
 * cómo recibir tu dinero» y ya no ofrece el plazo nuevo; en un mixto, «Te enviamos tus otras piezas.».
 * B7-quater T1 ([3]; D-d): si la dueña registró que el saldo SÍ entró a tiempo (la compensación lleva
 * `saldo_a_tiempo`), ya no dice «porque no recibimos tu saldo…» ni ofrece el plazo nuevo; con «saldo a
 * favor» solo se devuelve el saldo (lo adelantado ya está en su saldo a favor), como su correo.
 */
function PreventaVencida({
  v,
  compensaciones,
  ctx,
  numero,
  otras,
}: {
  v: NonNullable<MiPedido["preventa_vencida"]>;
  compensaciones: MiPedido["compensaciones"];
  ctx: ContextoMiPedido;
  numero: string;
  /** Lo de existencia sigue vivo: el vencimiento dejó el pedido en pagado (o ya salió). */
  otras: boolean;
}) {
  // Revisión de T1: sin la fecha, «antes de tu fecha límite» (antes salía «antes del tu fecha límite»).
  const antes = v.gracia_hasta ? `antes del ${finDelDia(v.gracia_hasta)}` : "antes de tu fecha límite";
  const wa = enlaceWhatsApp(ctx.whatsapp, `Hola, necesito ayuda con mi pedido ${numero}.`);
  // B7-quater T1 ([3]): la del vencimiento, no la que devuelve el saldo que llegó a tiempo.
  const noLiq = compensaciones.find((c) => c.causa === "no_liquidado" && !c.saldo_a_tiempo);
  const aTiempo = compensaciones.some((c) => c.saldo_a_tiempo === true);
  const envio = compensaciones.find((c) => c.causa === "envio_no_prestado");
  const monto = (c: (typeof compensaciones)[number]) => c.monto_de_pago + c.monto_de_saldo;
  const porElegir = (c: (typeof compensaciones)[number] | undefined): c is (typeof compensaciones)[number] =>
    c?.estado === "esperando_eleccion";
  const sinPena = v.regla === "sin_pena";
  const reclamar =
    noLiq?.estado === "credito_pendiente_cuenta"
      ? " Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido»."
      : "";
  const regla = sinPena
    ? " No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella."
    : v.regla !== "retener"
      ? aTiempo
        ? ` Te devolvemos el saldo que nos transferiste; lo que adelantaste ya está en tu saldo a favor.${reclamar}`
        : ` Lo que pagaste (${pesos(noLiq ? monto(noLiq) : v.adelantado)}) ya está en tu saldo a favor. No caduca.${reclamar}`
      : v.pena_tope === "anticipo_minimo"
        ? ` Como dice la cláusula 6.9 de nuestros términos, el anticipo mínimo de ${pesos(v.minimo)} no se devuelve.${
            porElegir(noLiq) ? ` Te devolvemos ${pesos(monto(noLiq))} que pagaste de más; elige cómo en «Mi pedido».` : ""
          }`
        : ` Como dice la cláusula 6.9 de nuestros términos, lo que adelantaste (${pesos(v.adelantado)}) no se devuelve.`;
  // Con la variante B el envío ya va en el saldo a favor; con la pena (o levantada después), aparte.
  const delEnvio =
    v.regla !== "saldo_a_favor" && porElegir(envio)
      ? ` Te devolvemos ${pesos(monto(envio))} del envío; elige cómo en «Mi pedido».`
      : "";
  return (
    <div className={CAJA}>
      <h3 className={TITULO}>Cancelamos tu preventa</h3>
      <p className={TEXTO}>
        {`Cancelamos tu preventa${v.productos.length ? ` de ${v.productos.join(", ")}` : ""} ${
          aTiempo
            ? "al vencer su plazo para liquidar. Revisamos tu comprobante: tu saldo nos llegó a tiempo."
            : `porque no recibimos tu saldo ni tu cancelación ${antes}.`
        }`}
        {regla}
        {delEnvio}
        {otras ? " Te enviamos tus otras piezas." : ""}
      </p>
      {/* Con la pena ya levantada (o el saldo registrado a tiempo) no hay plazo nuevo que ofrecer: la dueña ya lo revisó. */}
      {sinPena || aTiempo ? null : (
        <p className={`${TEXTO} mt-2`}>
          {`Si no pudiste pagar o cancelar por una falla nuestra (por ejemplo, el sitio no te dejó subir tu comprobante o no te llegaron nuestros avisos), escríbenos: no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9). Si ya habías transferido tu saldo ${antes} y no subiste el comprobante, escríbenos con él y lo revisamos.`}{" "}
          <EnlaceEscribir chat={ctx.chat} wa={wa} />
        </p>
      )}
    </div>
  );
}

function BloquePago({ mi, pago, ctx }: { mi: MiPedido; pago: PagoMiPedido; ctx: ContextoMiPedido }) {
  const ayudaWa = enlaceWhatsApp(ctx.whatsapp, `Hola, necesito ayuda con mi pedido ${mi.numero}.`);

  if (pago.tipo === "mercadopago") {
    return (
      <div className={CAJA}>
        <h3 className={TITULO}>Completa tu pago</h3>
        <p className={TEXTO}>
          Paga <b className="text-tinta">{pesos(pago.monto)}</b> con Mercado Pago para confirmar tu pedido.
          {pago.vence_en ? ` Tu pedido está apartado hasta el ${fechaHoraCentro(pago.vence_en)}.` : ""}
        </p>
        {/* 3h (C-005): si el pago no arrancó en el checkout, aquí se reintenta. Solo el pago inicial (mapa §2.3, D1). */}
        {mi.estado === "pendiente_pago" ? (
          <div className="mt-3">
            <BotonPagarMP numero={mi.numero} />
          </div>
        ) : null}
      </div>
    );
  }

  if (mi.paso === "pagas_al_recibir") {
    return (
      <div className={CAJA}>
        <h3 className={TITULO}>Pagas al recibir</h3>
        <p className={TEXTO}>
          {pago.vence_en ? `Apartado hasta el ${fechaHoraCentro(pago.vence_en)}` : "Apartado"} · Pagas{" "}
          <b className="text-tinta">{pesos(pago.monto)}</b> al recibir, en efectivo. Te escribimos por
          WhatsApp para acordar la entrega.
        </p>
      </div>
    );
  }

  const enRevision = pago.ronda.length > 0;
  // F13 (3d): el cargo del envío extra venció y el cron aún no lo cierra; lo atiende la tarjeta del mixto.
  if (!enRevision && pago.concepto === "envio_extra" && haVencido(pago.vence_en)) return null;
  const ultima = pago.rondas_previas.at(-1);
  // Con comprobantes en revisión el tope es el de 3 en revisión (pagó en partes), no falta de intentos.
  const limite = !enRevision && !pago.puede_subir && pago.motivo_no_subir === "LIMITE_COMPROBANTES";
  if (!enRevision && !pago.puede_subir && !limite) return null;

  // Si falta dinero (regla única de B3-bis T23: el «monto incompleto» más reciente, aunque después
  // haya otro rechazo), dice cuánto falta (§4.6), como el correo: sin poder subir, solo eso (B3-bis
  // T21); con intentos, que suba el comprobante del resto (B3-bis T22).
  const faltante = faltanteDe(pago);
  // B3-bis T22: con dinero de menos se le pide solo lo que falta, no el total otra vez.
  const porPagar = porPagarAhora(pago);
  const titulo = enRevision
    ? "Comprobante en revisión"
    : mi.estado === "cancelado"
      ? "¿Ya habías transferido?"
      : pago.concepto === "saldo"
        ? `¡Llegó! Liquida ${pesos(porPagar)}`
        : pago.concepto === "envio_extra"
          ? "Paga el envío de tus piezas en existencia"
          : "Completa tu transferencia";
  // En un cancelado manda la ventana del tardío, no el vence_en que ya pasó (V11).
  // B5 T12 (1): el saldo de preventa ya vencido sigue en sus días de gracia (puede subir hasta que
  // vencer_anticipos_preventa lo cierra): manda el fin de la gracia, como la frase de arriba.
  const finGraciaSaldo =
    pago.concepto === "saldo" && pago.vence_en ? masDias(pago.vence_en, ctx.graciaDias) : null;
  const hasta =
    mi.estado === "cancelado"
      ? (mi.cancelacion?.tardio_hasta ?? null)
      : finGraciaSaldo && haVencido(pago.vence_en)
        ? finGraciaSaldo
        : pago.vence_en;
  // B4 T14 (0048 §10.3; T&C 4.7): si ya se le devolvió lo que llegó de un pago incompleto, el
  // pedido ya no se reactiva (RECIBIDO_YA_DEVUELTO): lo que suba se le devuelve.
  const yaDevuelto = mi.compensaciones.some(
    (c) => c.causa === "pago_incompleto" && (c.estado === "transferido" || c.estado === "credito_emitido"),
  );
  const queSigue =
    mi.cancelacion?.origen === "plazo" && !yaDevuelto
      ? "si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor."
      : "te devolvemos ese dinero o, si lo prefieres, queda como saldo a favor.";
  // Sin intentos (3 rechazos u 8 comprobantes) ya no se le pide subir otro (A/H3).
  // B3-bis T23: si el último rechazo fue por otro motivo, primero ese motivo y luego lo que sigue faltando.
  const ultimaFalto = Number(ultima?.faltante ?? 0) > 0;
  // Revisión de T14: si lo recibido ya se le devolvió, con solo el resto el pedido no se reactiva
  // (RECIBIDO_YA_DEVUELTO): no se le dice cuánto falta ni que suba el resto.
  const devuelto = yaDevuelto && mi.estado === "cancelado";
  const rechazo = [
    !ultimaFalto && noAceptado(ultima?.motivo_rechazo ?? null),
    faltante > 0 &&
      (devuelto
        ? `Recibimos ${pesos(pago.monto - faltante)} y ya te los devolvimos.`
        : `Recibimos ${pesos(pago.monto - faltante)}; faltan ${pesos(faltante)}.`),
    !limite &&
      hasta &&
      !(devuelto && faltante > 0) &&
      `${faltante > 0 ? "Sube el comprobante del resto" : "Sube otro"} antes del ${fechaHoraCentro(hasta)}.`,
    !limite && intentos(pago.intentos_restantes),
  ]
    .filter(Boolean)
    .join(" ");
  const vencido = mi.estado !== "cancelado" && haVencido(pago.vence_en);
  // Pago inicial abierto sin intentos y ya vencido: la tienda espera antes de cancelar (0047, D2 y D3).
  // La marca «Me escribió a tiempo» solo protege el pago inicial (D3); el saldo vencido sigue su gracia.
  const escribirVencido = vencido && (pago.concepto === "completo" || pago.concepto === "anticipo");
  // Diseño 13.2 y 13.3 (filas 4 y 1): con el chat, la frase de su correo, letra por letra; sin él, WhatsApp como hoy.
  const porDonde = ctx.chat ? "un mensaje" : "por WhatsApp";
  const conQue = ctx.chat ? "una captura de tu comprobante" : "tu comprobante";
  const sinSubida =
    mi.estado === "cancelado"
      ? `Si ya nos habías transferido, escríbenos ${porDonde}${hasta ? ` antes del ${fechaHoraCentro(hasta)}` : ""} con ${conQue}: ${queSigue}`
      : escribirVencido && pago.vence_en
        ? `Tu plazo para escribirnos venció el ${fechaHoraCentro(pago.vence_en)}. Si nos escribiste antes, tu pedido no se cancela hasta que lo resolvamos contigo.`
        : finGraciaSaldo
          ? // B5 T12 (2): al saldo no lo protege la marca (D3): lo que la tienda sí hace (T&C 6.9).
            saldoSinSubida(fechaHoraCentro(finGraciaSaldo), mi.regla_no_liquidada)
          : vencido
            ? `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${porDonde}.`
            : // Borrador legal §4.6, «Tercer rechazo» (T&C 4.5).
              `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${porDonde}${hasta ? ` antes del ${fechaHoraCentro(hasta)}` : ""}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`;
  const avisoWa = enlaceWhatsApp(ctx.whatsapp, `Hola, ya subí mi comprobante del pedido ${mi.numero}.`);
  // B7-quater T1 ([2]; D-d): el saldo de una preventa caída que adjuntó la tienda ya no se debe. Dice lo
  // mismo que su correo (comprobante_recibido): ni «tu pedido ya no vence» ni que avise que lo subió.
  const saldoCaido = esSaldoDePreventaCaida(pago.concepto, mi.estado, mi.renglones);

  return (
    <div className={CAJA}>
      <h3 className={TITULO}>{titulo}</h3>

      {enRevision && saldoCaido ? (
        <p className={TEXTO}>{SALDO_CAIDO_EN_REVISION.join(" ")}</p>
      ) : enRevision ? (
        <>
          <p className={TEXTO}>
            En revisión desde el {fechaHoraCentro(pago.ronda[0].subido_en)} · tu pedido ya no vence
            {mi.contacto.horario ? ` · revisamos ${mi.contacto.horario}` : ""}.
          </p>
          {ctx.chat ? (
            // Diseño 7.5 y 13.1 (fila 18): la caja empieza con «Ya subí mi comprobante.» (`BORRADORES.comprobante`).
            <a
              href={hrefConBorrador(ctx.chat.href, "comprobante")}
              className="mt-3 inline-block rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave"
            >
              Avísale a la tienda con un mensaje
            </a>
          ) : avisoWa ? (
            <a
              href={avisoWa}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-block rounded-full border border-rosa-vivo px-5 py-2 text-[13px] font-semibold text-rosa-vivo hover:bg-rosa-suave"
            >
              Avísale a la tienda por WhatsApp que ya lo subiste
            </a>
          ) : null}
        </>
      ) : null}

      {!enRevision && ultima?.estado === "rechazado" ? (
        <p className="mb-2 rounded-[10px] border border-[#E2C5C5] bg-[#F6E7E7] px-3 py-2 text-[13px] text-tinta">
          {rechazo}
        </p>
      ) : null}

      {pago.puede_subir && !enRevision && mi.estado === "cancelado" ? (
        // Pedido cancelado que aún acepta un comprobante tardío (legal §4.6): no se
        // le pide transferir ni se le muestran los datos bancarios, solo subir lo que ya pagó.
        <p className={TEXTO}>
          Si ya nos habías transferido {pesos(porPagar)}, sube tu comprobante
          {hasta ? ` antes del ${fechaHoraCentro(hasta)}` : ""}: {queSigue}
        </p>
      ) : null}

      {pago.puede_subir && !enRevision && mi.estado !== "cancelado" ? (
        <>
          <p className={TEXTO}>
            Transfiere <b className="text-tinta">{pesos(porPagar)}</b>
            {hasta ? ` y sube tu comprobante antes del ${fechaHoraCentro(hasta)}.` : " y sube tu comprobante aquí."}
          </p>
          {pago.concepto === "saldo" || pago.concepto === "envio_extra" ? (
            // D1 (decisión del usuario, 2026-11-29): Mercado Pago solo sirve para el primer pago.
            <p className={TEXTO}>Este pago es solo por transferencia.</p>
          ) : null}
          {mi.datos_bancarios ? (
            <DatosBancarios d={mi.datos_bancarios} monto={porPagar} concepto={mi.numero} />
          ) : (
            <p className={TEXTO}>{`Pídenos los datos bancarios ${ctx.chat ? "con un mensaje" : "por WhatsApp"} para completar tu pago.`}</p>
          )}
          {ctx.activo ? (
            <p className="text-[12.5px] text-gris">
              Paga solo a esta cuenta: nunca te pediremos que pagues a otra. ¿Pagaste en partes? Sube
              todos tus comprobantes y los sumamos.
            </p>
          ) : null}
        </>
      ) : null}

      {pago.puede_subir ? (
        <SubirComprobante
          numero={mi.numero}
          etiqueta={enRevision ? "Agregar otro comprobante" : "Subir comprobante"}
          late={!enRevision}
        />
      ) : null}
      {pago.puede_reemplazar
        ? pago.ronda
            .filter((c) => c.propio && c.id)
            .map((c) => (
              <SubirComprobante
                key={c.id}
                numero={mi.numero}
                modo="reemplazar"
                reemplazaId={c.id}
                etiqueta="Reemplazar el que subí"
              />
            ))
        : null}
      {pago.puede_subir ? (
        <AvisoSimplificado contexto="comprobante" activo={ctx.activo} className="mt-2 text-[12px] text-gris" />
      ) : null}

      {limite ? (
        <p className={TEXTO}>
          {sinSubida}{" "}
          {!escribirVencido ? <EnlaceEscribir chat={ctx.chat} wa={ayudaWa} /> : null}
        </p>
      ) : null}
    </div>
  );
}

export function LoQueSigue({ mi, ctx }: { mi: MiPedido; ctx: ContextoMiPedido }) {
  const finGracia =
    mi.paso === "liquidar_vencido" && mi.pago?.vence_en ? masDias(mi.pago.vence_en, ctx.graciaDias) : null;
  // Cuando lo de existencia sale con la misma guía que el pedido (`guia_tracking` la hereda), no se repite.
  const guiaExistencia =
    mi.envio.guia_existencia && mi.envio.guia_existencia !== mi.envio.guia ? mi.envio.guia_existencia : null;
  return (
    <section aria-labelledby="lo-que-sigue" className="mb-[22px] rounded-[16px] border border-linea bg-white px-6 py-5">
      <h2 id="lo-que-sigue" className="mb-2 font-serif text-[18px] text-tinta">
        Lo que sigue
      </h2>
      <p className="text-[14px] text-tinta">
        {finGracia
          ? `Tu plazo venció; liquida o cancela antes del ${fechaHoraCentro(finGracia)}${
              mi.regla_no_liquidada === "retener" ? ", o pierdes tu anticipo" : ""
            }.`
          : mi.paso === "pago_no_aceptado" && ctx.chat
            ? PAGO_NO_ACEPTADO_CON_CHAT
            : TEXTO_PASO[mi.paso]}
      </p>
      {mi.compensaciones.map((c) => {
        const texto = devueltoYa(c);
        return texto ? (
          <p key={`devuelto-${c.id}`} className="mt-2 text-[13.5px] text-tinta">
            {texto}
          </p>
        ) : null;
      })}
      {mi.compensaciones
        .filter((c) => c.estado === "esperando_eleccion" || c.estado === "credito_pendiente_cuenta")
        .map((c) => (
          <EleccionCompensacion
            key={c.id}
            numero={mi.numero}
            c={c}
            porSesion={mi.por_sesion}
            haySesion={ctx.haySesion}
            activo={ctx.activo}
            consentimientoClabe={ctx.consentimientoClabe}
            cierraReactivar={elegirCierraReactivar(c.causa, mi.cancelacion, mi.cancelar.reactivable === true)}
          />
        ))}
      {mi.compensaciones
        .filter((c) => puedeCambiarASaldo(c))
        .map((c) => (
          <CambiarASaldo key={`a-saldo-${c.id}`} numero={mi.numero} c={c} porSesion={mi.por_sesion} />
        ))}
      {ofreceMixto(mi.mixto_atrasado) ? (
        <MixtoAtrasado numero={mi.numero} costo={mi.mixto_atrasado.costo_envio_extra} activo={ctx.activo} />
      ) : null}
      {mi.mixto_atrasado?.cargo?.estado === "aprobado" ? (
        <p className="mt-4 text-[13.5px] text-tinta">
          Recibimos el pago del envío de tus piezas en existencia: te las enviamos pronto.
        </p>
      ) : null}
      {mi.estado === "cancelado" && mi.cancelacion?.origen === "plazo" && mi.tipo === "contra_entrega" ? (
        <ApartadoVencido mi={mi} ctx={ctx} />
      ) : null}
      {mi.preventa_vencida ? (
        <PreventaVencida
          v={mi.preventa_vencida}
          compensaciones={mi.compensaciones}
          ctx={ctx}
          numero={mi.numero}
          otras={mi.estado !== "cancelado" && mi.renglones.some((r) => !r.cancelado_en)}
        />
      ) : null}
      {mi.pago ? <BloquePago mi={mi} pago={mi.pago} ctx={ctx} /> : null}
      {mi.envio.guia ? <Guia titulo="Rastreo de tu envío" paqueteria={mi.envio.paqueteria} guia={mi.envio.guia} /> : null}
      {guiaExistencia ? (
        // No hay `paqueteria_existencia`: sin nombre ni botón de rastreo, para no atribuirla a la paquetería del pedido.
        <Guia titulo="Rastreo de tus piezas en existencia" paqueteria={null} guia={guiaExistencia} />
      ) : null}
      {(mi.cancelar.reposiciones ?? []).map((r) => (
        <Reposicion key={r.id} r={r} />
      ))}
      <CancelarCompra
        numero={mi.numero}
        estado={mi.estado}
        cancelar={mi.cancelar}
        preventaIds={mi.renglones.filter((r) => r.es_preventa && !r.cancelado_en).map((r) => r.id)}
        porSesion={mi.por_sesion}
        activo={ctx.activo}
        whatsapp={ctx.whatsapp}
        chat={ctx.chat}
        // B4 T9: una bonificación por elegir no es el dinero de la devolución.
        porElegir={mi.compensaciones.some((c) => c.estado === "esperando_eleccion" && c.causa !== "bonificacion")}
        // B7-bis T1 (3): «Tu devolución» dice si su dinero ya va como saldo a favor o ya se transfirió.
        compensacionDevolucion={
          mi.compensaciones.find((c) => c.id === mi.cancelar.devolucion?.compensacion_id)?.estado ?? null
        }
      />
    </section>
  );
}

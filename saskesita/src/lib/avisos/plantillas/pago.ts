import {
  ELEGIR_CIERRA_REACTIVAR,
  esSaldoDePreventaCaida,
  SALDO_CAIDO_EN_REVISION,
  saldoSinSubida,
} from "@/lib/mi-pedido/reglas";
import { nombrePaqueteria } from "@/lib/rastreo";
import {
  CODIGO_REEMBOLSO,
  PlantillaIncompleta,
  datosParaPagar,
  dia,
  fecha,
  fechaHora,
  mesAnio,
  num,
  opcion,
  pesos,
  sinVacios,
  type Plantilla,
  type Render,
} from "./componer";

function entregaEstimada(r: Render): string | null {
  const p = r.pedido;
  const t = r.tiempos_entrega;
  if (!p || !t) return null;
  if (p.punto_entrega) return t.acapulco ? `Entrega en Acapulco: ${t.acapulco}.` : null;
  const rango = p.paqueteria ? t.paqueteria?.[p.paqueteria] : undefined;
  return rango
    ? `Tiempo de entrega aproximado con ${nombrePaqueteria(p.paqueteria)}: de ${rango.min} a ${rango.max} días hábiles desde que lo enviamos.`
    : null;
}

export const pedido_recibido: Plantilla = (r, sitio) => {
  const p = r.pedido;
  const prov = r.proveedor;
  if (!p?.version_terminos || !p.terminos_publicado_en)
    throw new PlantillaIncompleta("pedido_recibido: falta la versión de términos");
  if (!prov.titular_o_razon_social || !prov.domicilio?.calle)
    throw new PlantillaIncompleta("pedido_recibido: faltan los datos del proveedor");
  const monto = r.pago?.monto ?? 0;
  const vence = r.pago?.vence_en ?? null;
  const transferencia = p.metodo_pago === "transferencia_manual" && monto > 0;
  const preventas = r.renglones.filter((x) => x.es_preventa);
  const llegada = preventas.find((x) => x.llegada_prometida)?.llegada_prometida ?? null;
  // B7 T8: el anticipo que acepta en la casilla 2 del checkout («hoy pago {$anticipo}»), solo de las preventas.
  const anticipo = preventas.filter((x) => !x.cancelado_en).reduce((s, x) => s + Number(x.anticipo_monto), 0);
  return {
    asunto: `Recibimos tu pedido ${p.numero}`,
    titulo: "¡Gracias por tu compra!",
    parrafos: sinVacios([
      `Tu pedido ${p.numero} quedó registrado.`,
      r.pago && monto === 0 && "Pagado con tu saldo a favor.",
      p.metodo_pago === "contra_entrega" &&
        `Apartado hasta el ${vence ? fechaHora(vence) : "plazo que ves en «Mi pedido»"} · Punto: ${p.punto_entrega ?? "el que elegiste"} · Pagas ${pesos(monto)} al recibir, en efectivo. Te escribimos por WhatsApp para acordar la entrega.`,
      p.metodo_pago === "mercadopago" && vence && `Completa tu pago en Mercado Pago antes del ${fechaHora(vence)}.`,
      transferencia && datosParaPagar(r),
      transferencia && vence &&
        `Tienes 48 horas para enviarnos tu comprobante: súbelo en «Mi pedido» antes del ${fechaHora(vence)}. Te lo recordamos 24 horas antes.`,
      transferencia && "¿Pagaste en partes? Sube todos tus comprobantes (hasta 3) y los sumamos.",
      transferencia &&
        "Transfiere el monto exacto. Si pagas de más, te avisamos: en una preventa eliges si lo abonamos a tu saldo o te lo devolvemos; si no, te lo devolvemos (máximo 5 días hábiles después de que lo pidas).",
      preventas.length > 0 && r.preventa &&
        (Number(r.preventa.saldo) > 0
          ? `Tu preventa: hoy pagas el anticipo de ${pesos(anticipo)} y, cuando llegue, pagarás tu saldo de ${pesos(r.preventa.saldo)}. Apartamos tu pieza al verificar tu anticipo.`
          : // Revisión de T8: con «Pagar completo» no queda saldo (docs/legal §3.1: «Si la pagas completa,
            // te la enviamos en cuanto llegue.»).
            `Tu preventa: hoy la pagas completa (${pesos(anticipo)}) y te la enviamos en cuanto llegue. Apartamos tu pieza al verificar tu pago.`),
      llegada && `Fecha estimada: ${mesAnio(llegada)} (contamos los 90 días desde el ${dia(llegada)}).`,
      p.es_mixto && llegada &&
        `Tu pedido trae piezas en existencia y en preventa. Te lo enviamos completo cuando llegue la preventa (aprox. ${mesAnio(llegada)}) y esté pagada. Si la preventa se cancela (porque tú la cancelas, porque el proveedor la cancela o porque no pagas el saldo a tiempo), te enviamos lo de existencia sin costo extra. Si la preventa no llega en la fecha estimada, te preguntamos si prefieres esperar o que te enviemos ya lo de existencia; ese segundo envío lo pagas tú.`,
      entregaEstimada(r),
      "Este correo y «Mi pedido» son tu comprobante de compra.",
    ]),
    filas: [
      ...r.renglones.map((x): [string, string] => [
        `${x.producto_nombre}${x.variante_desc ? ` · ${x.variante_desc}` : ""}${x.cantidad > 1 ? ` ×${x.cantidad}` : ""}${x.es_preventa ? " · Preventa" : ""}${x.detalles_empaque ? ` · Empaque: ${x.detalles_empaque}` : ""}`,
        pesos(x.precio_unitario * x.cantidad),
      ]),
      ["Subtotal", pesos(p.subtotal)],
      ...(p.descuento > 0 ? ([["Descuento", `−${pesos(p.descuento)}`]] as [string, string][]) : []),
      ["Envío", p.envio === 0 ? "Gratis" : pesos(p.envio)],
      ...(p.saldo_aplicado > 0 ? ([["Saldo a favor aplicado", `−${pesos(p.saldo_aplicado)}`]] as [string, string][]) : []),
      ["Total", pesos(p.total)],
      // B7-bis T4: con contra entrega no paga nada al confirmar (docs/legal §4.5, como el checkout).
      [p.metodo_pago === "contra_entrega" ? "Pagas al recibir, en efectivo" : "A pagar ahora", pesos(monto)],
    ],
    pie: [
      `Términos aceptados: versión ${p.version_terminos} del ${fecha(p.terminos_publicado_en)} (${sitio}/legal/terminos?v=${encodeURIComponent(p.version_terminos)}).`,
      "Por ahora la tienda no emite factura (CFDI).",
    ],
  };
};

/**
 * «Te queda 1 intento.» / «Te quedan {n} intentos.» (D7: nunca «Te quedan 1 intentos»).
 * Sin `export`: index.ts reparte todo lo que exporta este archivo como plantilla.
 */
const intentos = (n: number) => (n === 1 ? "Te queda 1 intento." : `Te quedan ${n} intentos.`);

/**
 * 13.3 del diseño del chat (0053): el botón de los correos en los que lo único que le queda a la clienta
 * es escribirnos. Sin `export`, como `intentos`.
 */
const ESCRIBIR = "Escribir un mensaje";

/**
 * «antes del {fecha}», o «antes de la fecha que ves en «Mi pedido»» sin la fecha (nunca «antes del la
 * fecha…»), como `antesDel` de preventa.ts. Sin `export`, como `intentos`.
 */
const antesDel = (iso?: string | null) => (iso ? `antes del ${fechaHora(iso)}` : "antes de la fecha que ves en «Mi pedido»");

/** Borrador legal §4.6, «Tercer rechazo» (T&C 4.5). */
const tercerRechazo = (vence?: string | null) =>
  `Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje ${antesDel(vence)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`;

/**
 * Lo que sigue si ya había transferido, igual que «Mi pedido» (LoQueSigue, `queSigue`):
 * cancelado por plazo, reactivamos si hay piezas (T&C 4.7); si no, devolvemos o saldo a favor.
 */
const queSigueTardio = (origen: string | null | undefined) =>
  origen === "plazo"
    ? "si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor."
    : "te devolvemos ese dinero o, si lo prefieres, queda como saldo a favor.";

/** «No pudimos aceptar tu comprobante: {motivo}.» El motivo libre del panel puede venir sin punto. */
const noAceptado = (motivo: string | undefined) => {
  const m = (motivo ?? "").trim();
  return `No pudimos aceptar tu comprobante: ${m}${/[.!?]$/.test(m) ? "" : "."}`;
};

export const recordatorio_pago: Plantilla = (r) => {
  // 0047 (V6, D6): tras el último rechazo ya no puede subir; el recordatorio dice «escríbenos».
  if ((r.datos as { sin_subida?: boolean }).sin_subida === true)
    return {
      asunto: `Recuerda escribirnos · ${num(r)}`,
      botonChat: ESCRIBIR,
      titulo: "Tu plazo para pagar vence pronto",
      parrafos: [tercerRechazo(r.pago?.vence_en)],
    };
  // B3-bis T23: con dinero de menos pide solo lo que falta (regla única, como «Mi pedido»).
  const falta = Number(r.faltante_vigente ?? 0);
  return {
    asunto: `Recuerda subir tu comprobante · ${num(r)}`,
    titulo: "Tu plazo para pagar vence pronto",
    parrafos: sinVacios([
      falta > 0 && `Recuerda transferir los ${pesos(falta)} que faltan.`,
      datosParaPagar(r, falta > 0 ? falta : undefined),
      r.pago?.vence_en &&
        `${falta > 0 ? "Sube el comprobante del resto" : "Sube tu comprobante"} en «Mi pedido» antes del ${fechaHora(r.pago.vence_en)}. Si no lo recibimos a tiempo, cancelamos tu pedido y tus piezas vuelven a la venta.`,
    ]),
  };
};

/**
 * Revisión 2 de B7-ter T1 (D-d): ¿es el saldo de una preventa que ya se canceló por no liquidarse, con el
 * pedido vivo (un mixto que siguió con lo de existencia)? B7-quater T1 ([2]): la regla vive en
 * `esSaldoDePreventaCaida` (reglas.ts), la misma que usa «Mi pedido».
 */
const saldoDePreventaCaida = (r: Render): boolean =>
  esSaldoDePreventaCaida(r.pago?.concepto, r.pedido?.estado, r.renglones);

export const comprobante_recibido: Plantilla = (r) => ({
  asunto: `Recibimos tu comprobante · ${num(r)}`,
  titulo: "Recibimos tu comprobante",
  // Revisión 2 de B7-ter T1 (D-d): el panel adjuntó el saldo de su preventa caída para registrarlo y
  // devolverlo; ese saldo ya no se debe, así que «ya no vence» no dice lo que pasa.
  parrafos: saldoDePreventaCaida(r)
    ? [...SALDO_CAIDO_EN_REVISION]
    : sinVacios([
        `Tu pedido ya no vence mientras lo revisamos${r.tienda.horario ? ` (${r.tienda.horario})` : ""}.`,
        "Te avisamos por correo en cuanto verifiquemos tu pago.",
      ]),
});

export const comprobante_tardio_recibido: Plantilla = (r) => ({
  asunto: `Recibimos tu comprobante · ${num(r)}`,
  titulo: "Recibimos tu comprobante",
  parrafos: [
    "Tu pedido estaba cancelado: la tienda revisará si aún hay piezas.",
    "Si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso por transferencia o saldo a favor.",
  ],
});

export const comprobante_rechazado: Plantilla = (r) => {
  const d = r.datos as {
    motivo?: string;
    vence_en?: string;
    intentos_restantes?: number;
    faltante?: number;
    tardio?: boolean;
    tardio_hasta?: string;
    sin_subida?: boolean;
    preventa_caida?: boolean;
  };
  const propio = Number(d.faltante ?? 0);
  // B3-bis T23 (regla única): el faltante de este rechazo o, si fue por otro motivo, el que sigue
  // vigente de un «monto incompleto» anterior (lo agrega el trabajador al enviar).
  const faltante = propio > 0 ? propio : Number(r.faltante_vigente ?? 0);
  const restantes = d.intentos_restantes;
  // Ya no puede subir: 3 rechazos, u 8 comprobantes aunque le queden intentos (0047, datos.sin_subida).
  // Entonces nada le pide subir otro ni el resto (B3-bis T19), como en «Mi pedido».
  const sinSubida = restantes === 0 || d.sin_subida === true;
  const titulo = "Revisamos tu comprobante";
  // B3-bis T21 y T22: el asunto pide otro comprobante solo si el correo lo pide; si no, es el título.
  const correo = (pideOtro: boolean, parrafos: string[]) => ({
    asunto: `${pideOtro ? "Necesitamos otro comprobante" : titulo} · ${num(r)}`,
    titulo,
    parrafos,
    // 13.3 (0053): si no le pide otro comprobante, lo que sigue es escribirnos.
    ...(pideOtro ? {} : { botonChat: ESCRIBIR }),
  });
  const quedan = restantes == null ? "" : ` ${intentos(restantes)}`;
  // §4.6 «Monto incompleto»: con dinero de menos dice cuánto falta, no el motivo genérico.
  const recibido = `Recibimos ${pesos((r.pago?.monto ?? 0) - faltante)}; faltan ${pesos(faltante)}.`;
  // B3-bis T23: rechazado por otro motivo con dinero de menos de antes: primero el motivo, como «Mi pedido».
  const motivoAntes = faltante > 0 && !(propio > 0) ? [noAceptado(d.motivo)] : [];
  // §4.6 «Monto incompleto» y los intentos (el monto incompleto no gasta intento), igual que «Mi pedido» (B3-bis T22).
  const subeElResto = (antes: string) => [
    ...motivoAntes,
    `${recibido} Sube el comprobante del resto ${antes}.${quedan}`,
  ];
  // Sin poder subir: cuánto falta (B3-bis T21) o el motivo, igual que el aviso de «Mi pedido».
  const queFallo = faltante > 0 ? [...motivoAntes, recibido] : [noAceptado(d.motivo)];
  // B7-ter T1 (revisión; D-d, 0047 rechazar_revision): el saldo de una preventa que ya se canceló por no
  // liquidarse en un mixto que sigue vivo con lo de existencia. Ese plazo ya venció y no se recorre (la BD
  // no manda vence_en sino preventa_caida); ella ya no puede subir y ese saldo ya no se debe: ni «sube
  // otro», ni cuánto falta, ni datos bancarios (no la invitamos a transferir otra vez).
  if (d.preventa_caida === true)
    return correo(false, [
      noAceptado(d.motivo),
      "Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Si sí nos transferiste ese saldo, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.",
    ]);
  // 0047 (V3, D8): el pedido ya estaba cancelado (tardío). La BD no manda vence_en (ya venció)
  // y, si la ventana de 7 días sigue abierta, manda tardio y tardio_hasta. Sin datos bancarios.
  if (d.tardio === true || (!d.vence_en && r.pedido?.estado === "cancelado")) {
    const hasta = d.tardio_hasta ? fechaHora(d.tardio_hasta) : null;
    if (!hasta)
      return correo(false, [
        noAceptado(d.motivo),
        "Si sí nos transferiste, escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.",
      ]);
    // B3-bis T19: sin poder subir, lo mismo que «Mi pedido» en ese estado (D4/D7/D9, T&C 4.7).
    if (sinSubida)
      return correo(false, [
        ...queFallo,
        `Si ya nos habías transferido, escríbenos un mensaje antes del ${hasta} con una captura de tu comprobante: ${queSigueTardio(r.pedido?.cancelado_origen)}`,
      ]);
    return correo(
      true,
      faltante > 0
        ? subeElResto(`antes del ${hasta}`)
        : [noAceptado(d.motivo), `Si ya nos habías transferido, sube otro en «Mi pedido» antes del ${hasta}.${quedan}`],
    );
  }
  const vence = d.vence_en ?? r.pago?.vence_en ?? null;
  // B3-bis T21: sin poder subir no lleva datos bancarios (no la invitamos a transferir otra vez),
  // como «Mi pedido» y el recordatorio «escríbenos».
  // B5 T12 (2): al saldo de preventa no lo protege la marca «Me escribió a tiempo» (D3): el mismo
  // texto que «Mi pedido», con el fin de la gracia (gracia_hasta del render).
  if (sinSubida && r.pago?.concepto === "saldo" && r.pago.gracia_hasta)
    return correo(false, [...queFallo, saldoSinSubida(fechaHora(r.pago.gracia_hasta), r.pedido?.regla)]);
  if (sinSubida) return correo(false, [...queFallo, tercerRechazo(vence)]);
  const parrafos =
    faltante > 0 ? subeElResto(antesDel(vence)) : [noAceptado(d.motivo), `Sube otro ${antesDel(vence)}.${quedan}`];
  return correo(true, sinVacios([...parrafos, datosParaPagar(r, faltante > 0 ? faltante : undefined)]));
};

export const pago_de_mas: Plantilla = (r) => {
  const monto = Number((r.datos as { monto?: number }).monto ?? r.compensaciones[0]?.monto_base ?? 0);
  const abonar = r.compensaciones[0]?.opciones.includes("abonar_saldo");
  return {
    asunto: `Pagaste de más · ${num(r)}`,
    titulo: "Pagaste de más",
    parrafos: [
      `Al verificar tu pago vimos que nos transferiste ${pesos(monto)} de más.`,
      abonar
        ? "Elige en «Mi pedido» si lo abonamos a tu saldo pendiente (hasta cubrir el precio total) o te lo devolvemos: por transferencia, a más tardar 5 días hábiles después de que nos lo pidas, o como saldo a favor."
        : "Elige en «Mi pedido» cómo te lo devolvemos: por transferencia, a más tardar 5 días hábiles después de que nos lo pidas, o como saldo a favor.",
    ],
  };
};

export const plazo_extendido: Plantilla = (r) => {
  const vence = (r.datos as { vence_en?: string }).vence_en ?? r.pago?.vence_en ?? null;
  // B5 T8: con dinero de menos pide solo lo que falta (regla única de B3-bis T23, como «Mi pedido»).
  const falta = Number(r.faltante_vigente ?? 0);
  const aPagar = datosParaPagar(r, falta > 0 ? falta : undefined);
  // B5 T8 (B/PV-06; T&C 6.9 «No aplicamos esta pena…» y aviso 4 «Siempre»): el plazo nuevo que da
  // la administradora a una preventa que no se pudo pagar ni cancelar por una causa ajena a la clienta.
  // Va antes que las ramas de B3 (ajuste del maestro).
  if ((r.datos as { plazo_nuevo?: boolean }).plazo_nuevo === true)
    return {
      asunto: `Te damos un plazo nuevo para tu preventa · ${num(r)}`,
      titulo: "Tienes un plazo nuevo",
      ...((r.datos as { sin_subida?: boolean }).sin_subida === true ? { botonChat: ESCRIBIR } : {}),
      parrafos: sinVacios([
        "Como no pudiste pagar tu saldo o cancelar por una causa que no es tuya, no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9).",
        vence &&
          `Ahora tienes hasta el ${fechaHora(vence)} para pagar ${falta > 0 ? `los ${pesos(falta)} que faltan de ` : ""}tu saldo o cancelar; después tienes 3 días de gracia.`,
        aPagar,
        // B5-bis T15 (2): con 3 rechazos u 8 comprobantes (datos.sin_subida de dar_plazo_nuevo_preventa)
        // ya no puede subirlo: nos lo manda en un mensaje antes de la fecha nueva, como el tercer rechazo.
        // Texto nuevo: va al abogado.
        (r.datos as { sin_subida?: boolean }).sin_subida === true &&
          `Ya no puedes subir comprobantes desde el sitio: escríbenos un mensaje con una captura de tu comprobante ${antesDel(vence)}.`,
      ]),
    };
  // A/H4 (T&C 5.5): en contra entrega la fecha nueva es para entregar, no para subir un comprobante.
  if (r.pedido?.metodo_pago === "contra_entrega")
    return {
      asunto: `Te dimos otra fecha · ${num(r)}`,
      titulo: "Te dimos otra fecha",
      parrafos: [
        `Tu pedido queda apartado hasta el ${vence ? fechaHora(vence) : "plazo que ves en «Mi pedido»"} · Punto: ${r.pedido.punto_entrega ?? "el que elegiste"}. Te escribimos por WhatsApp para acordar la entrega.`,
      ],
    };
  return {
    asunto: `Te dimos más tiempo para pagar · ${num(r)}`,
    titulo: "Tienes más tiempo",
    parrafos: sinVacios([vence && `Ahora puedes subir tu comprobante hasta el ${fechaHora(vence)}.`, aPagar]),
  };
};

export const cancelado_plazo: Plantilla = (r) => {
  const d = r.datos as {
    tardio_hasta?: string;
    rondas_rechazadas?: number;
    sin_intentos?: boolean;
    subio?: boolean;
    compensacion_id?: string;
    /** B4-bis T15: un tardío todavía reactiva el pedido (_pedido_reactivable de la 0048). */
    reactivable?: boolean;
  };
  const tardio = d.tardio_hasta;
  if (r.pedido?.metodo_pago === "contra_entrega")
    return {
      asunto: `Cancelamos tu pedido ${num(r)}`,
      titulo: "Venció tu apartado",
      ...(tardio ? { botonChat: ESCRIBIR } : {}),
      parrafos: sinVacios([
        "Cancelamos tu pedido porque venció el apartado de 72 horas del pago contra entrega. Tus piezas vuelven a la venta.",
        // A/H4 (T&C 5.5): los 7 días naturales para escribir si se le pasó.
        tardio &&
          `Si se te pasó, escríbenos un mensaje antes del ${fechaHora(tardio)}: si las piezas siguen disponibles, coordinamos la entrega.`,
      ]),
    };
  const vence = r.pago?.vence_en ? fechaHora(r.pago.vence_en) : "plazo";
  // B4 T14 (0048 §10.2; T&C 8.3): si ya había llegado parte de un pago incompleto, nace una
  // compensación «pago_incompleto» con lo recibido: el correo dice cuánto y sus opciones, como
  // «compensacion_ofrecida», y que elegir saca ese dinero del pago (para reactivar tendría que
  // transferir el total; aprobar_revision, RECIBIDO_YA_DEVUELTO). El párrafo del borrador legal
  // §4.6 va tal cual (R12); la advertencia es texto nuevo, pendiente del abogado.
  const recibido = d.compensacion_id ? r.compensaciones.find((c) => c.causa === "pago_incompleto") : null;
  if (d.compensacion_id && !recibido) throw new PlantillaIncompleta("cancelado_plazo: falta la compensación");
  const siguen = queSigueTardio("plazo");
  return {
    asunto: `Cancelamos tu pedido ${num(r)}`,
    titulo: "Venció el plazo para pagar",
    // Con lo recibido, lo primero es elegir en «Mi pedido»: se queda «Ver mi pedido» (13.3).
    ...(tardio && d.sin_intentos === true && !recibido ? { botonChat: ESCRIBIR } : {}),
    parrafos: sinVacios([
      // 0047 (A/H2): si subió comprobantes, no decimos «no recibimos tu comprobante». B3-bis T19:
      // tampoco si todas sus rondas fueron de «monto incompleto» o se archivaron (datos.subio).
      Number(d.rondas_rechazadas ?? 0) > 0 || d.subio === true
        ? `Cancelamos tu pedido porque venció tu plazo del ${vence} sin un comprobante que pudiéramos aceptar.`
        : `Cancelamos tu pedido porque no recibimos tu comprobante antes del ${vence}.`,
      recibido &&
        `Ya nos habías transferido ${pesos(recibido.monto_de_pago)}: te los devolvemos. Elige en «Mi pedido» una de estas opciones:`,
      ...(recibido ? recibido.opciones.map((o) => `• ${opcion(o, recibido)}`) : []),
      recibido?.opciones.includes("reembolso") && CODIGO_REEMBOLSO,
      // B4-bis T15: solo si de verdad se reactivaría (sin saldo a favor ni cupón devueltos).
      recibido && tardio && d.reactivable === true && ELEGIR_CIERRA_REACTIVAR,
      // Borrador legal §4.6, «Cancelado por plazo»; sin intentos ya no puede subir (A/H3, D7).
      tardio &&
        (d.sin_intentos === true
          ? `¿Ya habías transferido? Escríbenos un mensaje con una captura de tu comprobante antes del ${fechaHora(tardio)}: ${siguen}`
          : `¿Ya habías transferido? Súbelo antes del ${fechaHora(tardio)}: ${siguen}`),
      "Si pasan esos 7 días y sí nos transferiste, escríbenos: te devolvemos tu dinero.",
    ]),
  };
};

/** Borrador legal §3.8, «Al elegir enviar ya». */
export const envio_extra_pendiente: Plantilla = (r) => {
  const d = r.datos as { monto?: number; vence_en?: string };
  const monto = Number(d.monto ?? r.pago?.monto ?? 0);
  return {
    asunto: `Paga el envío de tus piezas en existencia · ${num(r)}`,
    titulo: "Envío de tus piezas en existencia",
    parrafos: sinVacios([
      datosParaPagar(r, monto),
      d.vence_en && `Sube tu comprobante antes del ${fechaHora(d.vence_en)}.`,
      "Si no lo pagas a tiempo, no pasa nada: seguimos esperando tu preventa y puedes volver a pedirlo.",
    ]),
  };
};

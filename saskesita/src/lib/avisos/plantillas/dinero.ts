import { cerrarFrase } from "@/lib/formato";
import { nombrePaqueteria, rastreadorDe } from "@/lib/rastreo";
import type { Paqueteria } from "@/types/database";
import {
  ENVIOS_DEL_CAMBIO,
  NADA_POR_DEVOLVER,
  NADA_POR_DEVOLVER_CON_DESCUENTO,
  PROFECO_DESACUERDO,
  RECHAZO_DEVOLUCION,
  REGRESO_SIN_COSTO,
} from "@/lib/legales/textos-checkout";
import { ELEGIR_CIERRA_REACTIVAR } from "@/lib/mi-pedido/reglas";
import {
  BONIFICACION_33,
  CODIGO_REEMBOLSO,
  PlantillaIncompleta,
  conBonificacion,
  dia,
  domicilioTexto,
  fecha,
  lineasDevolucion,
  lineasSaldoDevuelto,
  num,
  opcion,
  pesos,
  sinVacios,
  type Compensacion,
  type Contenido,
  type Plantilla,
  type Render,
} from "./componer";

// A la clienta siempre «saldo a favor», nunca «crédito» (A.5, COH-33).
const CAUSA: Record<string, string> = {
  proveedor: "El proveedor canceló tu preventa.",
  retraso: "Tu preventa lleva más de 90 días de retraso.",
  no_liquidado: "Tu preventa se canceló porque no se liquidó a tiempo.",
  // D11: también es el pago de Mercado Pago que llega después de «Cancelar mi compra».
  pago_tardio: "Tu pago llegó después de que se canceló tu pedido.",
  cancelacion_con_pago: "Cancelamos tu pedido y ya habías pagado.",
  excedente: "Pagaste de más.",
  revocacion: "Cancelaste tu compra.",
  defecto: "Tu pieza llegó con un defecto, incompleta o distinta.",
  paqueteria: "Tu paquete llegó dañado o se perdió en el camino.",
  envio_no_prestado: "Ya no hace falta el envío que pagaste.",
  // B4 T14 (0048 §10; T&C 8.3): lo que llegó de un pago que quedó incompleto (venció el plazo, la
  // preventa venció o ya no hace falta cobrarlo).
  pago_incompleto: "Te devolvemos lo que ya nos habías transferido de un pago que quedó incompleto.",
};
/** B4-bis T15: lo recibido del cargo del envío aparte de un mixto, cerrado sin cobrarse. */
const ENVIO_APARTE_NO_SE_COBRA =
  "Te devolvemos lo que ya nos habías transferido para el envío aparte de tus piezas en existencia: ese cargo ya no se cobra.";
/**
 * Revisión de T15: el cargo anterior venció sin completarse y, al pedir otra vez el envío aparte, nació
 * uno nuevo en la misma llamada (_crear_cargo_envio_extra, cerrado_motivo «envio_extra_vencido»).
 */
const ENVIO_APARTE_VENCIDO =
  "Te devolvemos lo que ya nos habías transferido para el cargo anterior del envío aparte de tus piezas en existencia, que venció sin completarse. " +
  "El envío que volviste a pedir tiene un cargo nuevo, independiente de esta devolución.";
/**
 * B7-ter T1 (D-d, 0049): el saldo de una preventa que venció, transferido tarde. El pedido puede seguir
 * vivo (un mixto con lo de existencia): lo que se canceló fue la preventa.
 */
const SALDO_TARDIO = "Tu pago del saldo llegó después de que se canceló tu preventa.";
/**
 * B7-quater T1 ([3]; D-d, 0049): el saldo de una preventa caída llegó a tiempo y no había nada retenido que
 * devolver (aprobar_revision marca el aviso con `saldo_a_tiempo`, no con `sin_pena`). Con la regla «saldo a
 * favor» (`adelantado_en_saldo`) lo adelantado ya está en su saldo a favor; si la pena ya se había quitado
 * antes, lo adelantado se le ofreció aparte.
 */
const SALDO_A_TIEMPO = "Te devolvemos el saldo que nos transferiste.";
const SALDO_A_TIEMPO_EN_SALDO = "Te devolvemos el saldo que nos transferiste; lo que adelantaste ya está en tu saldo a favor.";
const causa = (c: Compensacion) =>
  c.causa === "pago_incompleto" && c.pago_concepto === "envio_extra"
    ? c.pago_cerrado_motivo === "envio_extra_vencido"
      ? ENVIO_APARTE_VENCIDO
      : ENVIO_APARTE_NO_SE_COBRA
    : c.causa === "pago_tardio" && c.pago_concepto === "saldo"
      ? SALDO_TARDIO
      : CAUSA[c.causa];
/**
 * B4 T9 (C/H5; T&C 9.4 y 13.2, D8): por qué se da la bonificación (`datos.supuesto`, 0048 §5.3). El
 * recordatorio de los 7 y 21 días solo trae `compensacion_id`: B4-bis T17 lo toma del supuesto de la
 * compensación (`bonificacion_supuesto`, que el render de la 0048 §9 ya trae).
 */
const SUPUESTO_BONIFICACION: Record<string, string> = {
  entrega_tardia: "porque no te entregamos tu pieza en el plazo que te ofrecimos",
  cancelacion_tienda: "porque cancelamos tu compra",
  paqueteria: "porque tu paquete se perdió o llegó dañado",
  defecto: "porque tu pieza llegó con un defecto, incompleta o distinta",
};
const LEY_BONIFICACION = "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor)";
const LFPC = "Además, conservas la bonificación y los derechos que te da la Ley Federal de Protección al Consumidor.";
/**
 * B4 T3 (C/H17, D9): la línea de la bonificación cuando aún hay que elegir. Texto de T&C 9.4, sin
 * parafrasear (R12). Cuándo aplica (`conBonificacion`) y la de la Política 3.3 (`BONIFICACION_33`,
 * la clienta ya eligió) viven en componer.ts: también las usa `cancelado`.
 */
const BONIFICACION_94 =
  "Además de las opciones anteriores, puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero, " +
  "conforme a los artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor. " +
  "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";

function primera(r: Render): Compensacion {
  const c = r.compensaciones[0];
  if (!c) throw new PlantillaIncompleta(`${r.tipo}: falta la compensación`);
  return c;
}

/**
 * B4 T9: la oferta de una bonificación (causa «bonificacion», 0048 §5.3). Dice por qué y cuánto, que
 * es aparte de lo que se devuelve y que va en dinero (saldo a favor solo si ella lo elige). Sin la
 * línea de la LFPC ni la de 9.4: esta ya es la bonificación.
 */
function ofrecerBonificacion(r: Render, c: Compensacion, recordatorio: boolean): Contenido {
  const supuesto = r.datos?.supuesto ?? c.bonificacion_supuesto;
  const porque =
    typeof supuesto === "string" && Object.hasOwn(SUPUESTO_BONIFICACION, supuesto)
      ? ` ${SUPUESTO_BONIFICACION[supuesto]}`
      : "";
  return {
    asunto: recordatorio
      ? `Todavía no eliges cómo recibir tu bonificación · ${num(r)}`
      : `Elige cómo recibir tu bonificación · ${num(r)}`,
    titulo: recordatorio ? "Te esperamos para elegir" : "Elige cómo recibir tu bonificación",
    parrafos: sinVacios([
      `Te damos una bonificación de ${pesos(c.monto_de_pago)}${porque} ${LEY_BONIFICACION}.`,
      "Es aparte de cualquier reembolso: no se descuenta de lo que te devolvemos.",
      "Te la pagamos en dinero; solo te la damos como saldo a favor si tú lo eliges.",
      "Elige en «Mi pedido» una de estas opciones:",
      ...c.opciones.map((o) => `• ${opcion(o, c)}`),
      c.opciones.includes("reembolso") &&
        "Por seguridad, para la transferencia te enviamos un código a este correo. Te la transferimos a más tardar 5 días hábiles después de que confirmes tu cuenta.",
    ]),
  };
}

function ofrecer(r: Render, recordatorio: boolean): Contenido {
  const c = primera(r);
  if (c.causa === "bonificacion") return ofrecerBonificacion(r, c, recordatorio);
  const bonificacion = conBonificacion(r, c);
  const marcas = r.datos as { sin_pena?: boolean; saldo_a_tiempo?: boolean; adelantado_en_saldo?: boolean };
  return {
    asunto: recordatorio ? `Todavía no eliges cómo recibir tu dinero · ${num(r)}` : `Elige cómo recibir tu dinero · ${num(r)}`,
    titulo: recordatorio ? "Te esperamos para elegir" : "Elige cómo recibir tu dinero",
    parrafos: sinVacios([
      // B5 T8 (B/PV-06; T&C 6.9): sin pieza para el plazo nuevo, dar_plazo_nuevo_preventa (0049)
      // ofrece devolver todo lo adelantado y marca el aviso con datos.sin_pena. El recordatorio de los
      // 7 y 21 días solo trae compensacion_id: el trabajador le copia la bandera (conSinPena).
      marcas.sin_pena === true
        ? "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella."
        : marcas.saldo_a_tiempo === true // B7-quater T1 ([3])
          ? marcas.adelantado_en_saldo === true
            ? SALDO_A_TIEMPO_EN_SALDO
            : SALDO_A_TIEMPO
          : causa(c),
      "Elige en «Mi pedido» una de estas opciones:",
      ...c.opciones.map((o) => `• ${opcion(o, c)}`),
      c.opciones.includes("reembolso") && CODIGO_REEMBOLSO,
      // B4-bis T15 (T&C 4.7): lo recibido de un pedido que un tardío todavía reactiva; lo mismo que
      // dicen cancelado_plazo y «Mi pedido». `reactivable` se calcula al enviar (_render_aviso).
      c.causa === "pago_incompleto" && r.pedido?.reactivable === true && ELEGIR_CIERRA_REACTIVAR,
      bonificacion ? BONIFICACION_94 : LFPC,
    ]),
  };
}

export const compensacion_ofrecida: Plantilla = (r) => ofrecer(r, false);
export const compensacion_recordatorio: Plantilla = (r) => ofrecer(r, true);

/**
 * Un solo correo con todo lo que se devuelve: las compensaciones que nacieron con la cancelación
 * (revocación, envío que ya no hace falta, lo recibido de un pago incompleto; el render de la 0048
 * §9 las junta por su creado_en) con sus opciones reales, y el saldo a favor que volvió con su
 * vigencia (B4 T13, C/H9 y C/H10). La oferta suelta del envío que ya no hace falta la suprime
 * _premisa_aviso_pedido (0047); lo recibido de un pago incompleto que cierra la revocación nace sin
 * correo propio (marca saskesita.recibido_sin_aviso, 0048 §10.7). «No habías pagado nada» solo si
 * no hay ni lo uno ni lo otro.
 */
export const cancelaste_tu_compra: Plantilla = (r) => {
  const dinero = [...lineasDevolucion(r), ...lineasSaldoDevuelto(r)];
  // B6 T10 (1; T&C 8.7 «si ya te habíamos enviado el pedido, de que recibamos las piezas»): canceló solo la
  // preventa con su paquete en camino (7.4); lo que pagó por ella y el envío se le ofrecen al registrar que
  // el paquete volvió, con su propio correo («Elige cómo recibir tu dinero»).
  const alVolver = (r.datos as { reembolso_al_volver?: unknown }).reembolso_al_volver === true;
  // B7 T0 (3): el envío solo se devuelve si costó (registrar_regreso_paquete, 0049: envio_costo > 0).
  const conEnvio = Number(r.pedido?.envio ?? 0) > 0;
  return {
    asunto: `Cancelaste tu compra ${num(r)}`,
    titulo: "Cancelaste tu compra",
    parrafos: sinVacios([
      `Recibimos tu cancelación del pedido ${num(r)}.`,
      ...(alVolver
        ? [
            ...dinero,
            `Lo que pagaste por tu preventa${conEnvio ? " y el envío" : ""} te lo devolvemos cuando el paquete que ya te habíamos enviado regrese a la tienda, o cuando la paquetería nos confirme que no va a regresar. Entonces te escribimos para que elijas reembolso o saldo a favor.`,
          ]
        : dinero.length
          ? dinero
          : [
              "No habías pagado nada, así que no hay nada que devolver. Si ya nos habías transferido, sube tu comprobante en «Mi pedido» o escríbenos, y te lo devolvemos.",
            ]),
    ]),
  };
};

/** Borrador legal cláusula 8.4. */
export const devolucion_solicitada: Plantilla = (r) => {
  const d = r.devolucion;
  const dom = domicilioTexto(r.proveedor);
  return {
    asunto: `Recibimos tu solicitud de devolución · ${num(r)}`,
    titulo: "Recibimos tu solicitud de devolución",
    parrafos: sinVacios([
      "Regrésanos las piezas sin usar y con todo lo que traían (caja, empaques y accesorios).",
      `Mándalas${dom ? ` a ${dom}` : ""} por una paquetería con número de rastreo o, si estás en Acapulco, entrégalas en persona en uno de nuestros puntos de entrega, en el día y la hora que acordemos por WhatsApp.`,
      "El envío de regreso (paquetería y seguro) lo pagas tú; en un punto de entrega no hay costo.",
      d?.enviar_antes_de && `Envíanos o entréganos las piezas antes del ${fecha(d.enviar_antes_de)}; si necesitas más tiempo, escríbenos.`,
    ]),
  };
};

/**
 * Sin descuento, como siempre. B4 T5 (C/H3; T&C 8.4 y 8.5): con un descuento por daño
 * demostrable (`datos.descuento_dano`, `datos.motivo_dano`, de _recibir_devolucion) dice cuánto
 * y por qué, que van las fotos (el trabajador las adjunta), lo que se devuelve y a dónde acudir
 * si no está de acuerdo. Sin motivo no sale: no se descuenta sin explicar.
 */
export const devolucion_recibida: Plantilla = (r) => {
  const d = r.datos as { descuento_dano?: unknown; motivo_dano?: unknown };
  const descuento = Number(d.descuento_dano ?? 0);
  // B4 T13 (C/H9, C/H10): lo que se devuelve, con sus opciones reales, y el saldo a favor repuesto.
  const dinero = [...lineasDevolucion(r), ...lineasSaldoDevuelto(r)];
  if (!(descuento > 0)) {
    return {
      asunto: `Recibimos tu devolución · ${num(r)}`,
      titulo: "Recibimos tu devolución",
      // B4 T6: sin compensación (lo pagado ya estaba comprometido) no promete un reembolso.
      parrafos: dinero.length ? dinero : [NADA_POR_DEVOLVER],
    };
  }
  const motivo = typeof d.motivo_dano === "string" ? d.motivo_dano.trim() : "";
  if (!motivo) throw new PlantillaIncompleta("devolucion_recibida: falta el motivo del descuento");
  return {
    asunto: `Recibimos tu devolución · ${num(r)}`,
    titulo: "Recibimos tu devolución",
    parrafos: sinVacios([
      `Descontamos ${pesos(descuento)} por daño: ${cerrarFrase(motivo)}`,
      "Te adjuntamos las fotos del daño.",
      ...(dinero.length ? dinero : [NADA_POR_DEVOLVER_CON_DESCUENTO]),
      PROFECO_DESACUERDO,
    ]),
  };
};

/**
 * B4 T6 (C/H3; T&C 8.4, D2, D3): el rechazo de una devolución (`datos.motivo` de
 * rechazar_devolucion, 0048 §4.4) dice por qué, que la tienda le regresa sus piezas sin costo y
 * a dónde acudir. En una reclamación («no_procede») va la explicación de la tienda. Sin un motivo
 * conocido no sale (se reintenta): no se rechaza sin explicar.
 */
export const devolucion_rechazada: Plantilla = (r) => {
  const d = r.datos as { motivo?: unknown; explicacion?: unknown };
  const motivo = typeof d.motivo === "string" ? d.motivo : "";
  if (motivo === "no_procede") {
    const explicacion = typeof d.explicacion === "string" ? d.explicacion.trim() : "";
    if (!explicacion) throw new PlantillaIncompleta("devolucion_rechazada: falta la explicación");
    return {
      asunto: `Revisamos tu reclamación · ${num(r)}`,
      titulo: "Revisamos tu reclamación",
      parrafos: [
        `Tu reclamación no procede: ${cerrarFrase(explicacion)}`,
        "Si ya nos mandaste tus piezas, te escribimos por WhatsApp para regresártelas sin costo para ti.",
        PROFECO_DESACUERDO,
      ],
    };
  }
  const razon = Object.hasOwn(RECHAZO_DEVOLUCION, motivo) ? RECHAZO_DEVOLUCION[motivo] : null;
  if (!razon) throw new PlantillaIncompleta(`devolucion_rechazada: motivo desconocido «${motivo}»`);
  return {
    asunto: `No pudimos aceptar tu devolución · ${num(r)}`,
    titulo: "No pudimos aceptar tu devolución",
    parrafos: [razon, REGRESO_SIN_COSTO, PROFECO_DESACUERDO],
  };
};

/**
 * B4-bis T18 (T&C 7.3, Política 5.1 y la Ayuda): la tienda le manda otra pieza por su reclamación
 * (reponer_pieza, 0048 §13). Dice qué piezas van, la guía si ya la hay (con `solo_guia`, el aviso
 * de la guía que llegó después), que el envío lo paga la tienda y que la bonificación de la 9.4
 * sigue a su alcance («además de la bonificación»). Sin piezas no sale: no se avisa a medias.
 */
export const reposicion_enviada: Plantilla = (r) => {
  const d = r.datos as {
    piezas?: { producto_nombre?: unknown; variante_desc?: unknown; cantidad?: unknown }[];
    guia?: unknown;
    paqueteria?: unknown;
    solo_guia?: unknown;
  };
  const piezas = (Array.isArray(d.piezas) ? d.piezas : [])
    .filter((x) => typeof x?.producto_nombre === "string" && Number(x.cantidad) > 0)
    .map(
      (x) =>
        `${Number(x.cantidad)} × ${String(x.producto_nombre)}${typeof x.variante_desc === "string" && x.variante_desc ? ` · ${x.variante_desc}` : ""}`,
    );
  if (!piezas.length) throw new PlantillaIncompleta("reposicion_enviada: faltan las piezas");
  const guia = typeof d.guia === "string" && d.guia.trim() ? d.guia.trim() : null;
  const paqueteria = typeof d.paqueteria === "string" && d.paqueteria ? d.paqueteria : null;
  const rastreo = guia ? rastreadorDe(paqueteria as Paqueteria | null) : null;
  const soloGuia = d.solo_guia === true && guia !== null;
  return {
    asunto: soloGuia
      ? `La guía de la pieza que te enviamos · ${num(r)}`
      : `Te enviamos otra pieza · ${num(r)}`,
    titulo: soloGuia ? "La guía de tu pieza nueva" : "Te enviamos otra pieza",
    parrafos: sinVacios([
      soloGuia
        ? "Ya salió la pieza que te enviamos por tu reclamación:"
        : "Por tu reclamación, te enviamos sin costo:",
      ...piezas,
      guia
        ? paqueteria
          ? `Va por ${nombrePaqueteria(paqueteria)} con la guía ${guia}.`
          : `Su guía de rastreo es ${guia}.`
        : "Te mandamos la guía de rastreo en cuanto salga.",
      ENVIOS_DEL_CAMBIO,
      BONIFICACION_33,
    ]),
    filas: [
      ...(guia && paqueteria ? ([["Paquetería", nombrePaqueteria(paqueteria)]] as [string, string][]) : []),
      ...(guia ? ([["Guía", guia]] as [string, string][]) : []),
      ...(rastreo && guia ? ([["Rastreo", rastreo.url(guia)]] as [string, string][]) : []),
    ],
  };
};

/**
 * B4-bis T17 (n.º 1; T&C 9.4): la bonificación no es un reembolso. Su registro y su pago se nombran
 * como bonificación; en efectivo, como una entrega; por Mercado Pago (D12), como un envío a esa cuenta.
 */
function tituloBonificacion(c: Compensacion, hecho: boolean): string {
  if (c.medio_devolucion === "efectivo") {
    return hecho ? "Te entregamos tu bonificación" : "Registramos la entrega de tu bonificación";
  }
  if (c.medio_devolucion === "mercadopago") {
    return hecho ? "Te enviamos tu bonificación a Mercado Pago" : "Registramos el envío de tu bonificación a Mercado Pago";
  }
  return hecho ? "Te transferimos tu bonificación" : "Registramos la transferencia de tu bonificación";
}

export const reembolso_registrado: Plantilla = (r) => {
  const c = primera(r);
  const monto = pesos(c.monto_transferir ?? c.monto_de_pago);
  const titulo = c.causa === "bonificacion" ? tituloBonificacion(c, false) : "Registramos tu reembolso";
  return {
    asunto: `${titulo} · ${num(r)}`,
    titulo,
    parrafos: sinVacios([
      c.medio_devolucion === "efectivo"
        ? `Te entregaremos ${monto} en efectivo. Te escribimos por WhatsApp para acordar el punto y la hora.`
        : c.medio_devolucion === "mercadopago" // D12
          ? c.causa === "bonificacion" // B4-bis T18b: la bonificación no se «devuelve» (T&C 9.4)
            ? `Te enviaremos tu bonificación de ${monto} a la cuenta de Mercado Pago con la que pagaste.`
            : `Te devolveremos ${monto} a la cuenta de Mercado Pago con la que pagaste.`
          : `Te transferiremos ${monto} a la CLABE terminada en ${c.clabe_ultimos4 ?? "····"}.`,
      c.transferir_antes_de && `Lo hacemos a más tardar el ${fecha(c.transferir_antes_de)}.`,
      conBonificacion(r, c) && BONIFICACION_33,
      "Si no fuiste tú, avísanos.",
    ]),
  };
};

export const reembolso_transferido: Plantilla = (r) => {
  const c = primera(r);
  const monto = pesos(c.monto_transferir ?? c.monto_de_pago);
  const titulo = c.causa === "bonificacion" ? tituloBonificacion(c, true) : "Te devolvimos tu dinero";
  return {
    asunto: `${titulo} · ${num(r)}`,
    titulo,
    parrafos: sinVacios([
      c.medio_devolucion === "efectivo"
        ? `Te entregamos ${monto} en efectivo.`
        : c.medio_devolucion === "mercadopago" // D12
          ? c.causa === "bonificacion" // B4-bis T18b
            ? `Te enviamos tu bonificación de ${monto} a tu cuenta de Mercado Pago.`
            : `Te devolvimos ${monto} a tu cuenta de Mercado Pago.`
          : `Te transferimos ${monto} a la CLABE terminada en ${c.clabe_ultimos4 ?? "····"}.`,
      c.referencia && `Referencia: ${c.referencia}.`,
      "Si no fuiste tú, avísanos.",
    ]),
  };
};

/** Borrador legal cláusula 10.6. */
export const reembolso_devuelto: Plantilla = (r) => ({
  asunto: `Tu banco rechazó la transferencia · ${num(r)}`,
  titulo: "Tu banco rechazó la transferencia",
  parrafos: ["Vuelve a elegir en «Mi pedido»: otra cuenta o saldo a favor."],
});

export const credito_emitido: Plantilla = (r) => {
  const c = primera(r);
  const monto = pesos(c.monto_credito ?? c.monto_base);
  const pendiente = c.estado === "credito_pendiente_cuenta";
  return {
    asunto: `Tienes saldo a favor · ${num(r)}`,
    titulo: "Tienes saldo a favor",
    parrafos: sinVacios([
      `Te dimos ${monto} de saldo a favor.`,
      // B7-bis T1 (2): lo mismo que el correo de la cancelación (componer.ts) y «Mi pedido»: se reclama
      // en «Mi pedido» (el código lo pide al pulsar «Pasar el saldo a favor a mi cuenta»).
      pendiente
        ? "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido»."
        : "Lo usas al pagar un pedido con tu sesión iniciada, marcando «Usar mi saldo a favor».",
      !pendiente && (c.saldo_expira_en ? `Vale hasta el ${dia(c.saldo_expira_en)}. Te lo recordamos 30 días antes.` : "No caduca."),
      conBonificacion(r, c) && BONIFICACION_33,
    ]),
  };
};

/** Borrador legal cláusula 11.3. */
export const saldo_por_vencer: Plantilla = (r) => {
  const d = r.datos as { monto?: number; expira_en?: string };
  const expira = r.saldo?.expira_en ?? d.expira_en ?? null;
  return {
    asunto: "Tu saldo a favor vence pronto",
    titulo: "Tu saldo a favor vence pronto",
    parrafos: sinVacios([
      `Tienes ${pesos(Number(r.saldo?.monto ?? d.monto ?? 0))} de saldo a favor${expira ? ` que vence el ${dia(expira)}` : ""}.`,
      "Úsalo al pagar un pedido con tu sesión iniciada, marcando «Usar mi saldo a favor».",
    ]),
    ruta: "/cuenta/preventas",
  };
};

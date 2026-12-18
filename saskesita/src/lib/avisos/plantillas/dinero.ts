import { ETIQUETA_CANCELACION_PANEL } from "@/lib/avisos/cancelacion-panel";
import {
  NADA_POR_DEVOLVER,
  NADA_POR_DEVOLVER_CON_DESCUENTO,
  PROFECO_DESACUERDO,
  RECHAZO_DEVOLUCION,
  REGRESO_SIN_COSTO,
} from "@/lib/legales/textos-checkout";
import {
  PlantillaIncompleta,
  dia,
  domicilioTexto,
  fecha,
  num,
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
};
const LFPC = "Además, conservas la bonificación y los derechos que te da la Ley Federal de Protección al Consumidor.";
/**
 * B4 T3 (C/H17, D9): si la tienda canceló por una causa suya (T&C 9.1 a y b) o
 * la paquetería perdió el paquete (7.3), el correo dice cómo pedir la
 * bonificación. Texto de T&C 9.4, sin parafrasear (R12). Con «paquete_regreso»
 * (7.4) la clienta eligió cancelar: no aplica.
 */
const CON_BONIFICACION = new Set(["danada_antes_envio", "error_inventario", "paquete_perdido"]);
const BONIFICACION_94 =
  "Además de las opciones anteriores, puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero, " +
  "conforme a los artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor. " +
  "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";
/** Lo mismo cuando la clienta ya eligió (no hay «opciones anteriores»): Política de devoluciones 3.3, sin parafrasear. */
const BONIFICACION_33 =
  "Además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero " +
  "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor). " +
  "Pídela por correo o por WhatsApp: te respondemos en 3 días hábiles y la resolvemos en un máximo de 15 días.";

/**
 * ¿La compensación de esta cancelación desde el panel da derecho a la bonificación (9.4)?
 * La causa viaja en `datos.causa_cancelacion`; el recordatorio de los 7 y 21 días
 * (`programar_recordatorios`) solo lleva `compensacion_id`, así que ahí sale de la
 * etiqueta fija del pedido.
 */
function conBonificacion(r: Render, c: Compensacion): boolean {
  if (c.causa !== "cancelacion_con_pago") return false;
  let causa = r.datos?.causa_cancelacion;
  if (typeof causa !== "string" && r.pedido?.cancelado_origen === "panel") {
    causa = Object.keys(ETIQUETA_CANCELACION_PANEL).find(
      (k) => ETIQUETA_CANCELACION_PANEL[k] === r.pedido?.motivo_cancelacion,
    );
  }
  return typeof causa === "string" && CON_BONIFICACION.has(causa);
}

function opcion(o: string, c: Compensacion): string {
  switch (o) {
    case "reembolso":
      return `Reembolso por transferencia de ${pesos(c.monto_de_pago)}${c.monto_de_saldo > 0 ? ` (y ${pesos(c.monto_de_saldo)} vuelven a tu saldo a favor)` : ""}`;
    case "credito":
      return `Saldo a favor de ${pesos(c.monto_base)}${c.bono_pct ? `, más ${c.bono_pct} % extra sobre lo que pagaste por la pieza` : ""}`;
    case "esperar":
      return "Seguir esperando tu pieza";
    case "efectivo":
      return `Efectivo de ${pesos(c.monto_de_pago)}`;
    case "abonar_saldo":
      return `Abonar ${pesos(c.monto_base)} a tu saldo pendiente`;
    default:
      return o;
  }
}

function primera(r: Render): Compensacion {
  const c = r.compensaciones[0];
  if (!c) throw new PlantillaIncompleta(`${r.tipo}: falta la compensación`);
  return c;
}

function ofrecer(r: Render, recordatorio: boolean): Contenido {
  const c = primera(r);
  const bonificacion = conBonificacion(r, c);
  return {
    asunto: recordatorio ? `Todavía no eliges cómo recibir tu dinero · ${num(r)}` : `Elige cómo recibir tu dinero · ${num(r)}`,
    titulo: recordatorio ? "Te esperamos para elegir" : "Elige cómo recibir tu dinero",
    parrafos: sinVacios([
      CAUSA[c.causa],
      "Elige en «Mi pedido» una de estas opciones:",
      ...c.opciones.map((o) => `• ${opcion(o, c)}`),
      c.opciones.includes("reembolso") &&
        "Por seguridad, para un reembolso te enviamos un código a este correo. Te lo transferimos a más tardar 5 días hábiles después de que confirmes tu cuenta.",
      bonificacion ? BONIFICACION_94 : LFPC,
    ]),
  };
}

export const compensacion_ofrecida: Plantilla = (r) => ofrecer(r, false);
export const compensacion_recordatorio: Plantilla = (r) => ofrecer(r, true);

export const cancelaste_tu_compra: Plantilla = (r) => {
  const cs = r.compensaciones;
  // Un solo correo con todo lo que se devuelve (revocación + envío que ya no hace falta): _premisa_aviso suprime la oferta suelta.
  const partes = cs.map((c) =>
    c.causa === "envio_no_prestado" ? `${pesos(c.monto_base)} del envío que ya no hace falta` : `${pesos(c.monto_base)} de lo que pagaste`,
  );
  return {
    asunto: `Cancelaste tu compra ${num(r)}`,
    titulo: "Cancelaste tu compra",
    parrafos: sinVacios([
      `Recibimos tu cancelación del pedido ${num(r)}.`,
      cs.length
        ? `Te devolvemos ${partes.join(" y ")}. Elige en «Mi pedido»${cs.length > 1 ? ", para cada cantidad," : ""} si lo quieres por transferencia o como saldo a favor. Hacemos el reembolso a más tardar 5 días hábiles después de que confirmes tu cuenta.`
        : "No habías pagado nada, así que no hay nada que devolver. Si ya nos habías transferido, sube tu comprobante en «Mi pedido» o escríbenos, y te lo devolvemos.",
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
  if (!(descuento > 0)) {
    return {
      asunto: `Recibimos tu devolución · ${num(r)}`,
      titulo: "Recibimos tu devolución",
      // B4 T6: sin compensación (lo pagado ya estaba comprometido) no promete un reembolso.
      parrafos: r.compensaciones[0]
        ? [
            "Te devolvemos lo que pagaste por esas piezas; elige en «Mi pedido» si lo quieres por transferencia o como saldo a favor.",
            "Hacemos el reembolso a más tardar 5 días hábiles después de que confirmes tu cuenta.",
          ]
        : [NADA_POR_DEVOLVER],
    };
  }
  const motivo = typeof d.motivo_dano === "string" ? d.motivo_dano.trim() : "";
  if (!motivo) throw new PlantillaIncompleta("devolucion_recibida: falta el motivo del descuento");
  const c = r.compensaciones[0];
  return {
    asunto: `Recibimos tu devolución · ${num(r)}`,
    titulo: "Recibimos tu devolución",
    parrafos: sinVacios([
      `Descontamos ${pesos(descuento)} por daño: ${motivo.replace(/[.\s]+$/, "")}.`,
      "Te adjuntamos las fotos del daño.",
      c
        ? `Te devolvemos ${pesos(c.monto_base)}; elige en «Mi pedido» si lo quieres por transferencia o como saldo a favor.`
        : NADA_POR_DEVOLVER_CON_DESCUENTO,
      c && "Hacemos el reembolso a más tardar 5 días hábiles después de que confirmes tu cuenta.",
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
        `Tu reclamación no procede: ${explicacion.replace(/[.\s]+$/, "")}.`,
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

export const reembolso_registrado: Plantilla = (r) => {
  const c = primera(r);
  const monto = pesos(c.monto_transferir ?? c.monto_de_pago);
  return {
    asunto: `Registramos tu reembolso · ${num(r)}`,
    titulo: "Registramos tu reembolso",
    parrafos: sinVacios([
      c.medio_devolucion === "efectivo"
        ? `Te entregaremos ${monto} en efectivo. Te escribimos por WhatsApp para acordar el punto y la hora.`
        : c.medio_devolucion === "mercadopago" // D12
          ? `Te devolveremos ${monto} a la cuenta de Mercado Pago con la que pagaste.`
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
  return {
    asunto: `Te devolvimos tu dinero · ${num(r)}`,
    titulo: "Te devolvimos tu dinero",
    parrafos: sinVacios([
      c.medio_devolucion === "efectivo"
        ? `Te entregamos ${monto} en efectivo.`
        : c.medio_devolucion === "mercadopago" // D12
          ? `Te devolvimos ${monto} a tu cuenta de Mercado Pago.`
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
      pendiente
        ? "Para usarlo, crea una cuenta con el correo de este pedido y reclámalo con el código que te enviamos a ese correo."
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

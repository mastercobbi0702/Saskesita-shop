import { nombrePaqueteria } from "@/lib/rastreo";
import {
  PlantillaIncompleta,
  datosParaPagar,
  dia,
  fecha,
  fechaHora,
  mesAnio,
  num,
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
        `Tu preventa: hoy pagas el anticipo y, cuando llegue, pagarás tu saldo de ${pesos(r.preventa.saldo)}. Apartamos tu pieza al verificar tu anticipo.`,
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
      ["A pagar ahora", pesos(monto)],
    ],
    pie: [
      `Términos aceptados: versión ${p.version_terminos} del ${fecha(p.terminos_publicado_en)} (${sitio}/legal/terminos?v=${encodeURIComponent(p.version_terminos)}).`,
      "Por ahora la tienda no emite factura (CFDI).",
    ],
  };
};

export const recordatorio_pago: Plantilla = (r) => ({
  asunto: `Recuerda subir tu comprobante · ${num(r)}`,
  titulo: "Tu plazo para pagar vence pronto",
  parrafos: sinVacios([
    datosParaPagar(r),
    r.pago?.vence_en &&
      `Sube tu comprobante en «Mi pedido» antes del ${fechaHora(r.pago.vence_en)}. Si no lo recibimos a tiempo, cancelamos tu pedido y tus piezas vuelven a la venta.`,
  ]),
});

export const comprobante_recibido: Plantilla = (r) => ({
  asunto: `Recibimos tu comprobante · ${num(r)}`,
  titulo: "Recibimos tu comprobante",
  parrafos: sinVacios([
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
  const d = r.datos as { motivo?: string; vence_en?: string; intentos_restantes?: number; faltante?: number };
  const vence = d.vence_en ?? r.pago?.vence_en ?? null;
  const cuando = vence ? fechaHora(vence) : "la fecha que ves en «Mi pedido»";
  const faltante = Number(d.faltante ?? 0);
  const parrafos =
    faltante > 0
      ? [`Recibimos ${pesos((r.pago?.monto ?? 0) - faltante)}; faltan ${pesos(faltante)}. Sube el comprobante del resto antes del ${cuando}.`]
      : d.intentos_restantes === 0
        ? [
            `No pudimos aceptar tu comprobante: ${d.motivo ?? ""}`,
            `Ya no puedes subir comprobantes desde el sitio. Escríbenos por WhatsApp antes del ${cuando}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
          ]
        : [
            `No pudimos aceptar tu comprobante: ${d.motivo ?? ""}`,
            `Sube otro antes del ${cuando}. Te quedan ${d.intentos_restantes ?? 0} intentos.`,
          ];
  return {
    asunto: `Necesitamos otro comprobante · ${num(r)}`,
    titulo: "Revisamos tu comprobante",
    parrafos: sinVacios([...parrafos, datosParaPagar(r, faltante > 0 ? faltante : undefined)]),
  };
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
  return {
    asunto: `Te dimos más tiempo para pagar · ${num(r)}`,
    titulo: "Tienes más tiempo",
    parrafos: sinVacios([
      vence && `Ahora puedes subir tu comprobante hasta el ${fechaHora(vence)}.`,
      datosParaPagar(r),
    ]),
  };
};

export const cancelado_plazo: Plantilla = (r) => {
  if (r.pedido?.metodo_pago === "contra_entrega")
    return {
      asunto: `Cancelamos tu pedido ${num(r)}`,
      titulo: "Venció tu apartado",
      parrafos: [
        "Cancelamos tu pedido porque venció el apartado de 72 horas del pago contra entrega. Tus piezas vuelven a la venta.",
      ],
    };
  const tardio = (r.datos as { tardio_hasta?: string }).tardio_hasta;
  return {
    asunto: `Cancelamos tu pedido ${num(r)}`,
    titulo: "Venció el plazo para pagar",
    parrafos: sinVacios([
      `Cancelamos tu pedido porque no recibimos tu comprobante antes del ${r.pago?.vence_en ? fechaHora(r.pago.vence_en) : "plazo"}.`,
      tardio &&
        `¿Ya habías transferido? Súbelo en «Mi pedido» antes del ${fechaHora(tardio)}: si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.`,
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

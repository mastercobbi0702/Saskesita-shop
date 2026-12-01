import { nombrePaqueteria, rastreadorDe } from "@/lib/rastreo";
import type { Paqueteria } from "@/types/database";
import { mesAnio, num, pesos, sinVacios, type Plantilla, type Render } from "./componer";

function guia(r: Render, numero = r.pedido?.guia ?? null): [string, string][] {
  const p = r.pedido;
  if (!p) return [];
  const rastreo = numero ? rastreadorDe(p.paqueteria as Paqueteria | null) : null;
  return [
    ...(p.paqueteria ? ([["Paquetería", nombrePaqueteria(p.paqueteria)]] as [string, string][]) : []),
    ...(numero ? ([["Guía", numero]] as [string, string][]) : []),
    ...(rastreo && numero ? ([["Rastreo", rastreo.url(numero)]] as [string, string][]) : []),
  ];
}

const llegadaPreventa = (r: Render) =>
  r.renglones.find((x) => x.es_preventa && x.llegada_prometida)?.llegada_prometida ?? null;

export const apartado: Plantilla = (r) => {
  const llegada = llegadaPreventa(r);
  return {
    asunto: `Tu preventa quedó apartada · ${num(r)}`,
    titulo: "Verificamos tu anticipo",
    parrafos: sinVacios([
      "Tu pieza quedó apartada.",
      `Cuando llegue a la tienda${llegada ? ` (aprox. ${mesAnio(llegada)})` : ""} te avisamos por correo y tendrás 7 días para pagar tu saldo${r.preventa ? ` de ${pesos(r.preventa.saldo)}` : ""}.`,
      "Puedes cancelarla en «Mi pedido» mientras siga activa y te devolvemos lo que pagaste.",
    ]),
  };
};

export const pago_verificado: Plantilla = (r) => ({
  asunto: `Verificamos tu pago · ${num(r)}`,
  titulo: "¡Verificamos tu pago!",
  parrafos: ["Tu pedido ya está pagado y lo estamos preparando.", "Te avisamos cuando salga, con su número de guía."],
});

export const preventa_liquidada: Plantilla = (r) => ({
  asunto: `Recibimos tu saldo · ${num(r)}`,
  titulo: "¡Tu preventa está pagada!",
  parrafos: ["Verificamos el pago de tu saldo.", "Preparamos tu pedido y te avisamos cuando salga."],
});

export const pago_recibido_contra_entrega: Plantilla = (r) => ({
  asunto: `Registramos tu pago · ${num(r)}`,
  titulo: "Registramos tu pago en efectivo",
  parrafos: ["Gracias: tu pedido ya está pagado."],
});

export const pedido_reactivado: Plantilla = (r) => ({
  asunto: `Reactivamos tu pedido ${num(r)}`,
  titulo: "Recibimos tu pago",
  parrafos: ["Verificamos tu transferencia y reactivamos tu pedido: tus piezas siguen apartadas para ti."],
});

export const preparando: Plantilla = (r) => ({
  asunto: `Estamos preparando tu pedido · ${num(r)}`,
  titulo: "Preparando tu pedido",
  parrafos: ["Estamos empacando tus piezas. Te avisamos cuando salga, con su número de guía."],
});

export const enviado: Plantilla = (r) => ({
  asunto: `Tu pedido ${num(r)} va en camino`,
  titulo: "¡Tu pedido va en camino!",
  parrafos: ["Ya lo entregamos a la paquetería."],
  filas: guia(r),
});

export const guia_actualizada: Plantilla = (r) => ({
  asunto: `Actualizamos la guía de tu envío · ${num(r)}`,
  titulo: "Nueva guía de rastreo",
  parrafos: ["Usa esta guía para rastrear tu paquete."],
  filas: guia(r),
});

export const en_camino: Plantilla = (r) => ({
  asunto: `Tu paquete está en reparto · ${num(r)}`,
  titulo: "Tu paquete está en reparto",
  parrafos: ["La paquetería lo tiene en ruta de entrega."],
  filas: guia(r),
});

export const entregado: Plantilla = (r) => ({
  asunto: `Tu pedido ${num(r)} fue entregado`,
  titulo: "¡Tu pedido llegó!",
  parrafos: [
    "Si algo no está bien con tus piezas, escríbenos.",
    "Puedes cancelar tu compra hasta 5 días hábiles después de recibirla, desde «Mi pedido».",
  ],
});

export const entregado_contra_entrega: Plantilla = (r) => ({
  asunto: `Entregado y pagado · ${num(r)}`,
  titulo: "Entregado y pagado",
  parrafos: [
    "Gracias por tu compra: registramos la entrega y tu pago en efectivo.",
    "Puedes cancelar tu compra hasta 5 días hábiles después de recibirla, desde «Mi pedido».",
  ],
});

export const cancelado: Plantilla = (r) => ({
  asunto: `Cancelamos tu pedido ${num(r)}`,
  titulo: "Tu pedido se canceló",
  parrafos: sinVacios([
    r.pedido?.motivo_cancelacion && `Motivo: ${r.pedido.motivo_cancelacion}`,
    "Si ya habías pagado, te escribimos para que elijas cómo recibir tu dinero: reembolso por transferencia o saldo a favor. Una cancelación nuestra nunca te cuesta.",
  ]),
});

/** Borrador legal §3.8, «Enviado». */
export const existencia_enviada: Plantilla = (r) => ({
  asunto: `Te enviamos tus piezas en existencia · ${num(r)}`,
  titulo: "Tus piezas en existencia van en camino",
  parrafos: sinVacios([
    `Te enviamos tus piezas en existencia.${r.pedido?.guia_existencia ? ` Guía: ${r.pedido.guia_existencia}.` : ""}`,
    "Tu preventa te llega después, cuando llegue y esté pagada.",
  ]),
  filas: guia(r, r.pedido?.guia_existencia ?? null),
});

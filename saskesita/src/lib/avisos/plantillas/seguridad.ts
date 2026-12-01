import { num, type Plantilla } from "./componer";

export const enlace_pedido: Plantilla = (r) => ({
  asunto: `Tu enlace a «Mi pedido» · ${num(r)}`,
  titulo: "Tu enlace a «Mi pedido»",
  parrafos: [
    "Con este enlace ves tu pedido, subes comprobantes y eliges opciones. Vale 30 días.",
    "No lo compartas. Si tú no lo pediste, avísanos.",
  ],
});

export const acceso_recuperado: Plantilla = (r) => ({
  asunto: `Alguien recuperó el acceso a tu pedido · ${num(r)}`,
  titulo: "Se recuperó el acceso a tu pedido",
  parrafos: [
    "Se usó un código enviado a este correo para abrir tu pedido.",
    "Si fuiste tú, no tienes que hacer nada. Si no, genera un enlace nuevo en «Mi pedido»: los anteriores dejan de funcionar.",
  ],
});

export const enlaces_revocados: Plantilla = (r) => ({
  asunto: `Tu enlace nuevo a «Mi pedido» · ${num(r)}`,
  titulo: "Generamos un enlace nuevo",
  parrafos: ["Los enlaces anteriores de tu pedido ya no funcionan. Usa este."],
});

// Va al correo ANTERIOR: no lleva enlace a «Mi pedido» (procesar.ts no emite token para este tipo).
export const correo_corregido: Plantilla = (r) => ({
  asunto: `Cambiamos el correo de tu pedido ${num(r)}`,
  titulo: "Cambiamos el correo de tu pedido",
  parrafos: [
    `Por seguridad te avisamos: el pedido ${num(r)} ahora usa otro correo.`,
    "Si tú no lo pediste, escríbenos por WhatsApp.",
  ],
});

import { num, PlantillaIncompleta, type Plantilla } from "./componer";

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

// Parte 2 (0052): la tienda corrigió los datos de entrega desde el panel. Va al correo del pedido con la
// dirección nueva completa y, del teléfono, solo los últimos 4 dígitos. Sin enlace a «Mi pedido»
// (procesar.ts no emite token para este tipo).
export const envio_corregido: Plantilla = (r) => {
  const e = r.entrega_corregida;
  if (!e) throw new PlantillaIncompleta("envio_corregido: faltan los datos de entrega corregidos");
  const filas: [string, string][] = [
    ["Quién recibe", e.nombre_destinatario],
    ["Calle y número", e.calle],
    ["Ciudad", e.ciudad],
    ["Estado", e.estado ?? ""],
    ["Código postal", e.cp],
    ["Punto de entrega", e.punto_entrega ?? ""],
    ["Teléfono", e.telefono_final ? `termina en ${e.telefono_final}` : ""],
  ];
  return {
    asunto: `Actualizamos los datos de entrega de tu pedido ${num(r)}`,
    titulo: "Actualizamos los datos de entrega de tu pedido",
    parrafos: [
      `Cambiamos los datos de entrega del pedido ${num(r)}. Así quedaron:`,
      "Si tú no pediste este cambio, escríbenos por WhatsApp o desde Contacto.",
    ],
    filas: filas.filter(([, valor]) => valor !== ""),
  };
};

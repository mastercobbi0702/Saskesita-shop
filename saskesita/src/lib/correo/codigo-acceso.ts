import { envolver, escaparHtml } from "@/lib/correo/plantillas";
import { pesos } from "@/lib/formato";

/**
 * Correo del código de 6 dígitos (spec §3.5 «Códigos»). No pasa por la bandeja
 * de avisos: el servidor lo manda directo con Resend en cuanto la BD lo genera
 * (mapa §3.6). Vale 15 minutos y un solo uso.
 */
export type PropositoCodigo = "recuperar_enlace" | "confirmar_compensacion" | "cancelar_compra";

const ASUNTO: Record<PropositoCodigo, string> = {
  recuperar_enlace: "Tu código para ver tu pedido",
  confirmar_compensacion: "Tu código para confirmar tu elección del pedido",
  cancelar_compra: "Tu código para cancelar o devolver tu compra",
};

const SIN_PEDIRLO_RECUPERAR =
  "Si tú no lo pediste, ignora este correo: sin el código nadie puede hacer cambios en tu pedido.";
/**
 * B4 T13 (C/H15): confirmar una elección o cancelar se pide desde el enlace privado del pedido; si
 * ella no lo pidió, alguien más tiene ese enlace. El botón se llama así en «Mi pedido»
 * (SeguridadEnlace).
 */
const SIN_PEDIRLO_ENLACE =
  "Si tú no lo pediste, no compartas este código y avísanos: alguien tiene el enlace de tu pedido. " +
  "Entra a «Mi pedido» y toca «¿Compartiste este enlace? Genera uno nuevo».";

export function correoCodigo(d: {
  proposito: PropositoCodigo;
  numero: string;
  codigo: string;
  monto?: number | null;
  clabeUltimos4?: string | null;
}): { asunto: string; html: string; texto: string } {
  const para =
    d.proposito === "confirmar_compensacion" && d.monto && d.clabeUltimos4
      ? ` para enviar ${pesos(d.monto)} a la CLABE terminada en ${d.clabeUltimos4}`
      : "";
  const lineas = [
    `Tu código es: ${d.codigo}`,
    `Es para tu pedido ${d.numero}${para}.`,
    "Vale 15 minutos y solo funciona una vez.",
    d.proposito === "recuperar_enlace" ? SIN_PEDIRLO_RECUPERAR : SIN_PEDIRLO_ENLACE,
  ];
  const html = envolver(
    `<p style="margin:0 0 12px;font-size:15px;">Tu código es:</p>
     <p style="margin:0 0 18px;font-size:30px;font-weight:700;letter-spacing:6px;">${escaparHtml(d.codigo)}</p>
     ${lineas.slice(1).map((l) => `<p style="margin:0 0 10px;font-size:14px;line-height:1.5;">${escaparHtml(l)}</p>`).join("")}`,
  );
  return { asunto: `${ASUNTO[d.proposito]} ${d.numero}`, html, texto: lineas.join("\n") };
}

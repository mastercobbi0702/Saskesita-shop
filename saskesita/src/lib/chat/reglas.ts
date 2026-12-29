/**
 * Reglas puras del chat (diseño 7.4; contrato 5.8). No importa nada de servidor ni de React: lo
 * usan el navegador, las acciones y las pruebas. `normalizarTextoChat` y `largoChat` son las
 * gemelas de `public._chat_texto` y de `char_length` (0053 §3); chat-texto-gemela.test.ts las
 * compara. P3·T1 y P6·T6 agregan lo suyo al final.
 */
export const MAX_TEXTO = 2000;
export const MAX_FOTOS_MENSAJE = 3;
export const MAX_FOTOS_CONVERSACION = 50;
export const INTERVALO_MS = 10_000;
/** La forma de la ruta de una foto: la misma del CHECK de mensajes_fotos.ruta. */
export const RUTA_FOTO = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CONTROLES = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g; // Cc salvo \t y \n
const ORILLA = "[ \\t\\n\\u00A0\\u2000-\\u200B\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]";
const ORILLAS = new RegExp(`^${ORILLA}+|${ORILLA}+$`, "g");
export const normalizarTextoChat = (t: string) =>
  t.replace(/\r\n/g, "\n").replace(CONTROLES, "").replace(ORILLAS, "");
/** Como char_length de Postgres: puntos de código. "\u{1F600}".length es 2; aquí, 1. */
export const largoChat = (t: string) => Array.from(t).length;

export type ErrorMensaje = "CHAT_TEXTO_LARGO" | "CHAT_FOTOS_MAXIMO" | "CHAT_MENSAJE_VACIO";
/** Normaliza y revisa en el orden de _chat_registrar_mensaje: largo, fotos y vacío. */
export function revisarMensaje(texto: string, fotos: number): ErrorMensaje | null {
  const t = normalizarTextoChat(texto);
  if (largoChat(t) > MAX_TEXTO) return "CHAT_TEXTO_LARGO";
  if (fotos > MAX_FOTOS_MENSAJE) return "CHAT_FOTOS_MAXIMO";
  if (t === "" && fotos === 0) return "CHAT_MENSAJE_VACIO";
  return null;
}

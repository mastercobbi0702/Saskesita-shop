/**
 * Utilidades de contacto. El número de WhatsApp vive en la configuración
 * (panel → Configuración → Contacto). Mientras la tienda no tenga un número
 * real, el seed trae un marcador (`527440000000`) que NO debe generar enlaces:
 * un `wa.me` hacia ese número sería un enlace muerto.
 */

/** Marcador de número de WhatsApp del seed: no es un número real. */
export const WHATSAPP_PLACEHOLDER = "527440000000";

/**
 * Devuelve el enlace `wa.me` para el número dado, o `null` si el número no está
 * configurado (vacío) o sigue siendo el marcador del seed. Centraliza la lógica
 * para que ningún componente arme un enlace de WhatsApp muerto.
 */
export function enlaceWhatsApp(numero?: string | null): string | null {
  const digitos = (numero ?? "").replace(/\D/g, "");
  if (!digitos || digitos === WHATSAPP_PLACEHOLDER) return null;
  return `https://wa.me/${digitos}`;
}

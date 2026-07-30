/**
 * Validaciones de entrada compartidas (módulo PURO, sin `server-only`: lo
 * importan tanto Server Actions como componentes de cliente, p. ej. el checkout).
 * Centraliza la validación de correo que antes vivía duplicada byte a byte en
 * auth/actions.ts, acciones-boletin.ts y formulario-checkout.tsx.
 */

/**
 * Validación razonable de correo: usuario@dominio.tld, sin espacios. No pretende
 * ser un validador RFC completo (imposible con regex), pero descarta los errores
 * típicos mejor que un `includes("@")`.
 */
export const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** true si `correo` tiene un formato de correo razonable. */
export function esCorreoValido(correo: string): boolean {
  return REGEX_CORREO.test(correo);
}

/**
 * Normaliza un correo (recorta espacios y pasa a minúsculas) y valida su
 * formato. Devuelve el correo normalizado o `null` si no es válido.
 */
export function normalizarCorreo(crudo: string): string | null {
  const correo = crudo.trim().toLowerCase();
  return esCorreoValido(correo) ? correo : null;
}

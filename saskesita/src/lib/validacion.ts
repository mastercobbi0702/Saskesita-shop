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

/**
 * Teléfono de México para el WhatsApp de la contra entrega (A/H5): 10 dígitos,
 * con o sin lada de país (+52 o 521) y con cualquier separador. En México
 * ningún número de 10 dígitos empieza con 0 o 1, así que «52 1 744 123 456»
 * (le falta un dígito) no pasa como «1744123456». Devuelve los 10 dígitos o
 * `null` (también si no es texto: una Server Action se puede llamar a mano).
 * Es el mismo criterio que `crear_pedido` (0046): `'^(521?)?[2-9][0-9]{9}$'`
 * sobre los dígitos.
 */
export function telefonoMx(crudo: unknown): string | null {
  if (typeof crudo !== "string") return null;
  const m = /^(?:521?)?([2-9]\d{9})$/.exec(crudo.replace(/\D/g, ""));
  return m ? m[1] : null;
}

/**
 * CP de Acapulco (zonas 393xx a 399xx): la contra entrega solo es ahí (T&C E). El mismo
 * criterio que `crear_pedido` (0046) y `corregir_envio_pedido` (0052): `'^39[3-9]\d{2}$'`.
 */
export function esCpAcapulco(cp: string): boolean {
  return /^39[3-9]\d{2}$/.test(cp.trim());
}

/**
 * CLABE interbancaria: 18 dígitos (3 de banco, 3 de plaza, 11 de cuenta y 1
 * verificador). El verificador sigue el algoritmo de Banxico: cada uno de los
 * 17 primeros dígitos se multiplica por los pesos 3, 7, 1 (cíclicos), se suma
 * el último dígito de cada producto, y el verificador es lo que le falta a esa
 * suma para llegar a la siguiente decena.
 *
 * Validarlo atrapa casi cualquier dígito mal tecleado o transpuesto al
 * capturarla a mano, que es justo el riesgo que importa: una CLABE mal escrita
 * manda el dinero de la clienta a una cuenta ajena.
 */
const PESOS_CLABE = [3, 7, 1] as const;

/** Quita espacios y guiones, que se aceptan como separadores al capturarla. */
export function normalizarClabe(cruda: string): string {
  return cruda.replace(/[\s-]/g, "");
}

/** Dígito verificador que les corresponde a los 17 primeros dígitos. */
export function digitoVerificadorClabe(primeros17: string): number {
  let suma = 0;
  for (let i = 0; i < 17; i++) {
    suma += (Number(primeros17[i]) * PESOS_CLABE[i % 3]) % 10;
  }
  return (10 - (suma % 10)) % 10;
}

/** true si `clabe` (ya normalizada) tiene 18 dígitos y su verificador cuadra. */
export function esClabeValida(clabe: string): boolean {
  if (!/^\d{18}$/.test(clabe)) return false;
  return digitoVerificadorClabe(clabe.slice(0, 17)) === Number(clabe[17]);
}

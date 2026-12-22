/** Largo máximo aceptado para un destino; más largo no es una ruta nuestra. */
const LARGO_MAXIMO = 2048;
/** Origen ficticio para resolver la ruta sin depender del dominio real. */
const BASE = "http://interno.invalid";

/**
 * Devuelve una ruta interna segura para redirigir tras autenticación.
 *
 * Acepta SOLO rutas relativas del mismo origen: deben empezar con "/" pero no
 * con "//" (que el navegador interpretaría como protocolo-relativa y permitiría
 * saltar a un dominio externo). Rechaza en cualquier posición los caracteres
 * de control, el espacio y la barra invertida: el navegador borra el tabulador
 * y los saltos de línea, y trata "\" como "/", así que "/\t/x.com" o "/\x.com"
 * terminarían siendo "//x.com". Al final resuelve la ruta contra un origen
 * ficticio, exige que no salga de él y que la ruta ya resuelta tampoco empiece
 * con "//" (los segmentos con punto: "/.//x.com" o "/panel/..//x.com" quedan
 * en "//x.com"). Devuelve la ruta resuelta. Cualquier valor que no cumpla regresa a
 * `porDefecto`. Previene vulnerabilidades de Open Redirect.
 *
 * Por defecto cae a `/cuenta` porque la mayoría de usuarios son clientes; el
 * personal llega a `/panel` por la resolución por rol del login (no por este
 * default). Quien necesite un destino distinto debe pasarlo explícito.
 */
export function rutaInternaSegura(
  valor: string | null | undefined,
  porDefecto = "/cuenta",
): string {
  if (
    typeof valor !== "string" ||
    valor.length === 0 ||
    valor.length > LARGO_MAXIMO
  ) {
    return porDefecto;
  }
  if (
    !valor.startsWith("/") ||
    valor.startsWith("//") ||
    /[\u0000- \u007f\\]/.test(valor)
  ) {
    return porDefecto;
  }
  try {
    const url = new URL(valor, BASE);
    const ruta = url.pathname + url.search + url.hash;
    // Al resolver los segmentos con punto, "/.//x.com" o "/%2e%2e//x.com"
    // quedan en "//x.com": se revisa otra vez ya resuelta.
    return url.origin === BASE && !ruta.startsWith("//") ? ruta : porDefecto;
  } catch {
    return porDefecto;
  }
}

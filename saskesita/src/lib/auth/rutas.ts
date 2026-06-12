/**
 * Devuelve una ruta interna segura para redirigir tras autenticación.
 *
 * Acepta SOLO rutas relativas del mismo origen: deben empezar con "/" pero no
 * con "//" ni "/\" (que el navegador interpretaría como protocolo-relativas y
 * permitirían saltar a un dominio externo). Cualquier valor que no cumpla
 * regresa a `porDefecto`. Previene vulnerabilidades de Open Redirect.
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
    typeof valor === "string" &&
    valor.startsWith("/") &&
    !valor.startsWith("//") &&
    !valor.startsWith("/\\")
  ) {
    return valor;
  }
  return porDefecto;
}

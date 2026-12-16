/**
 * Devuelve una ruta interna segura para redirigir tras autenticación.
 *
 * Acepta SOLO rutas relativas del mismo origen: deben empezar con "/" pero no
 * con "//" ni "/\" (que el navegador interpretaría como protocolo-relativas y
 * permitirían saltar a un dominio externo). Tampoco acepta caracteres de
 * control: el navegador borra el tabulador y los saltos de línea, y "/\t/x.com"
 * terminaría siendo "//x.com". Cualquier valor que no cumpla regresa a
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
    typeof valor === "string" &&
    valor.startsWith("/") &&
    !valor.startsWith("//") &&
    !valor.startsWith("/\\") &&
    !/[\u0000-\u001f\u007f]/.test(valor)
  ) {
    return valor;
  }
  return porDefecto;
}

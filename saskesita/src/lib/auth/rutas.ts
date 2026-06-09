/**
 * Devuelve una ruta interna segura para redirigir tras autenticación.
 *
 * Acepta SOLO rutas relativas del mismo origen: deben empezar con "/" pero no
 * con "//" ni "/\" (que el navegador interpretaría como protocolo-relativas y
 * permitirían saltar a un dominio externo). Cualquier valor que no cumpla
 * regresa a `porDefecto`. Previene vulnerabilidades de Open Redirect.
 */
export function rutaInternaSegura(
  valor: string | null | undefined,
  porDefecto = "/panel",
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

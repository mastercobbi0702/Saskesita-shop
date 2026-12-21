/**
 * B7-bis T2 (10) · La petición que dispara el botón de una acción, para `pulsarHasta`
 * (tests/helpers/simulacion.ts). Sin Playwright ni la base: la prueba unitaria
 * tests/unit/peticion-accion.test.ts la importa.
 */

/**
 * ¿Es la petición de la acción de un botón? La acción del servidor (POST con la cabecera
 * `next-action`) o, si la página aún no hidrataba, el envío del formulario (una navegación POST),
 * las dos al mismo origen de la página. B7-bis T2: cualquier otro POST (la medición, un error que
 * se reporta, el RSC de una recarga) no cuenta: antes contaba y el botón ya no se volvía a pulsar.
 */
export function esPeticionDeLaAccion(
  req: {
    method(): string;
    url(): string;
    headers(): Record<string, string>;
    isNavigationRequest(): boolean;
  },
  origen: string,
): boolean {
  if (req.method() !== "POST") return false;
  let mismoOrigen = false;
  try {
    mismoOrigen = new URL(req.url()).origin === origen;
  } catch {
    return false;
  }
  if (!mismoOrigen) return false;
  return "next-action" in req.headers() || req.isNavigationRequest();
}

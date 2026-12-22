/**
 * B7-quater · Cada acción del panel termina con una recarga dura (`window.location.reload()` en
 * useAccionPanel y sus copias: el arreglo del bug de Next #86055). Hasta que llega el documento nuevo, la
 * página vieja sigue en pantalla, y en cuanto la acción responde vuelve a habilitar sus botones: una
 * aserción que cae ahí ve lo de antes (un texto que ya estaba) y un clic o un fill van a la página que se
 * está yendo (con su `desde` viejo, o React los borra al hidratar la nueva).
 *
 * `esperarRecarga` hace la acción y espera el `load` del documento recargado. La espera se arma ANTES de
 * la acción, para no perder una recarga rápida. La acción puede ser un clic o un bucle que reintenta
 * (`pulsarHasta`, `toPass`): basta con que una vuelta la dispare. Si la acción no recarga (salió mal), la
 * espera vence con su tope.
 */
import type { Page } from "@playwright/test";

export async function esperarRecarga(
  page: Page,
  accion: () => Promise<unknown>,
  timeout = 60_000,
): Promise<void> {
  const recarga = page.waitForEvent("load", { timeout });
  // Si la acción truena, su error es el que cuenta: que el tope de esta espera no salga después como un
  // rechazo sin manejar.
  recarga.catch(() => {});
  await accion();
  await recarga;
}

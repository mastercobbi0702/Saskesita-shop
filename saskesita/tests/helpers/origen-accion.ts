/**
 * H3 · Una acción del servidor pedida desde otro sitio, o a mano sin `Origin`, de punta a punta.
 *
 * El POST que manda el navegador al pulsar el botón lleva el `Origin` de la tienda web. Aquí se toma
 * ese POST real (su cuerpo con el token del formulario y la cabecera `next-action`) y Playwright lo
 * reenvía al servidor desde fuera del navegador (`route.fetch`) con el `Origin` que pide la prueba
 * (`null`: sin la cabecera), como lo mandaría una página ajena o un script; la respuesta del servidor
 * le llega al navegador. Con el código de la acción sin `exigirMismoOrigen`, la baja sin `Origin`
 * pasa (200): el reenvío no le pone un `Origin` por su cuenta.
 */
import type { Page, Route } from "@playwright/test";
import { esPeticionDeLaAccion } from "./peticion-accion";

/**
 * Corre `disparar` (el clic en el botón de la acción) y reenvía la primera petición de la acción con
 * `origen` en lugar del Origin del navegador. Devuelve el estado HTTP con que respondió el servidor.
 */
export async function accionConOrigen(
  page: Page,
  origen: string | null,
  disparar: () => Promise<unknown>,
): Promise<number> {
  const propio = new URL(page.url()).origin;
  let listo!: (estado: number) => void;
  let fallo!: (e: unknown) => void;
  const respuesta = new Promise<number>((res, rej) => {
    listo = res;
    fallo = rej;
  });
  let tomada = false;
  const reenviar = async (route: Route) => {
    const req = route.request();
    if (tomada || !esPeticionDeLaAccion(req, propio)) return route.fallback();
    tomada = true;
    try {
      const cabeceras = { ...(await req.allHeaders()) };
      delete cabeceras.origin;
      if (origen !== null) cabeceras.origin = origen;
      const r = await route.fetch({ headers: cabeceras });
      listo(r.status());
      await route.fulfill({ response: r });
    } catch (e) {
      fallo(e);
      await route.abort().catch(() => {});
    }
  };
  // La acción va a la URL de la página; se toma por la petición, no por la URL.
  const todas = () => true;
  await page.route(todas, reenviar);
  try {
    await disparar();
    return await respuesta;
  } finally {
    await page.unroute(todas, reenviar);
  }
}

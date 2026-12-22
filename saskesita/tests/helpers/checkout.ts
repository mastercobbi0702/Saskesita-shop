/**
 * B7 T2 (decisión M11) · Las casillas de aceptación del checkout (A.3 «Aceptación expresa»;
 * docs/legal §4.4) solo existen con la tienda encendida. `marcarCasillasLegales(page)` marca
 * las que la página muestra, para que la misma E2E compre con la tienda apagada y con toda la
 * suite encendida (`TIENDA_ENCENDIDA=1`). La llaman todas las E2E de checkout justo antes de
 * «Confirmar pedido», con el carrito y el método ya elegidos (la de la pena solo sale con
 * saldo de preventa por pagar).
 *
 * Quién decide si hay casillas es la base (`pedido_confiable.activo`), no un tiempo de espera:
 * el bloque legal es un módulo perezoso y tarda un momento en aparecer.
 *
 * B7-bis T2: afirmaciones fuertes. Con la tienda apagada, contar 0 casillas pasaba aunque el
 * checkout aún no se hubiera pintado: primero se espera lo que se pinta en lugar del bloque legal
 * (la línea «Al confirmar tu pedido aceptas nuestros Términos…» bajo el botón). Con la tienda
 * encendida, la de la pena se busca cuando el bloque ya se pintó (la de términos está a la vista).
 */
import { expect, type Page } from "@playwright/test";
import { consultaPg } from "./pedido-confiable";

/** ¿La tienda está encendida en la base local? (la pasada encendida o `encenderTienda()`). */
export async function tiendaEncendida(): Promise<boolean> {
  const [fila] = await consultaPg<{ activo: boolean | null }>(
    "select (valor ->> 'activo')::boolean as activo from public.configuracion where clave = 'pedido_confiable'",
  );
  return fila?.activo === true;
}

export async function marcarCasillasLegales(page: Page): Promise<void> {
  const terminos = page.locator("#acepta-terminos");
  if (!(await tiendaEncendida())) {
    // Lo que el checkout pinta en lugar del bloque legal: ya se pintó y sin casillas.
    await expect(
      page.getByText("Al confirmar tu pedido aceptas nuestros", { exact: false }),
      "con la tienda apagada el checkout pinta la línea de los Términos bajo el botón",
    ).toBeVisible();
    await expect(terminos, "con la tienda apagada el checkout no lleva casillas").toHaveCount(0);
    return;
  }
  await terminos.check();
  await page.locator("#acepta-privacidad").check();
  // Con el bloque legal ya pintado (la de términos está a la vista), la de la pena está o no según
  // el carrito.
  await expect(terminos).toBeVisible();
  const pena = page.locator("#acepta-pena");
  if (await pena.isVisible()) await pena.check();
}

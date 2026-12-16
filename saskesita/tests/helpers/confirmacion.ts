/**
 * Helpers e2e del diálogo de confirmación del panel (fase 6). No importan Vitest.
 */
import type { Page } from "@playwright/test";

/**
 * Acepta cada diálogo de confirmación del panel que aparezca (reemplaza a
 * `page.on("dialog", (d) => d.accept())`, que era para `confirm()` del navegador).
 * No sirve para los que piden escribir algo: esos se llenan a mano.
 */
export async function aceptarConfirmaciones(page: Page): Promise<void> {
  await page.addLocatorHandler(page.locator("dialog[data-confirmacion][open]"), async (d) => {
    await d.locator("[data-confirmar]").click();
  });
}

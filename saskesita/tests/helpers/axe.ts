/**
 * axe de la página completa con su <title> ya puesto (H1, CI nocturno sobre main, corrida 51185249625).
 *
 * Tras una acción o una navegación del lado del cliente (el redirect de una server action, un `router.push`
 * o un `router.refresh()`), Next 16 pinta el cuerpo nuevo un instante antes que el <title>: la metadata va en
 * su propia frontera de Suspense («Next.Metadata») y su fila llega al final de la respuesta RSC. En ese hueco
 * el <html> no tiene <title> y axe reporta «document-title». Por eso, antes de axe se espera el título EXACTO
 * del estado que se revisa, sin esperas fijas: axe ve la página ya asentada y, de paso, la prueba exige que
 * ese estado tenga su título. Un axe acotado con `.include(…)` no lo necesita: «document-title» solo mira el
 * <html>.
 */
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export async function axeDePagina(
  page: Page,
  titulo: string | RegExp,
  etiquetas: string[] = ["wcag2a", "wcag2aa"],
): Promise<Awaited<ReturnType<AxeBuilder["analyze"]>>> {
  await expect(page, "el <title> de este estado, antes de axe").toHaveTitle(titulo);
  return new AxeBuilder({ page }).withTags(etiquetas).analyze();
}

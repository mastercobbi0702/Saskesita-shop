import { test as base, expect } from "@playwright/test";

/**
 * `test`/`expect` extendidos para Saskesita. Importa desde aquí en vez de
 * `@playwright/test`.
 *
 * Qué hace: tras cada `page.goto`, espera a que la red quede en reposo
 * (`networkidle`). Esto le da tiempo a React a TERMINAR de revelar el contenido
 * que llega por streaming (Suspense / `loading.tsx`) y a eliminar las copias
 * OCULTAS que deja durante ese reveal.
 *
 * Por qué: en el servidor local (build de producción en Docker, más lento que
 * la nube), las aserciones a veces corrían mientras React aún revelaba, y un
 * selector que debía matchear UN elemento resolvía a DOS (la copia visible + la
 * oculta) → "strict mode violation"; o el contenido aún no estaba (count 0). No
 * es un bug de la app, sino de tiempo en un servidor lento.
 *
 * La espera no bloquea el test si la red nunca llega a "idle" (timeout + catch);
 * es solo un margen para que asiente el render.
 */
export const test = base.extend({
  page: async ({ page }, usar) => {
    const gotoOriginal = page.goto.bind(page);
    page.goto = async (url, opciones) => {
      const respuesta = await gotoOriginal(url, opciones);
      await page
        .waitForLoadState("networkidle", { timeout: 10_000 })
        .catch(() => {});
      return respuesta;
    };
    await usar(page);
  },
});

export { expect };

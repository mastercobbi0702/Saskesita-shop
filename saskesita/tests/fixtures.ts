import { test as base, expect, type Page } from "@playwright/test";
import { Client } from "pg";
import { ESPERA_CANDADO_MS, fijarConexionCandados, tomarCandadoConfig, type ModoCandado } from "./helpers/candado";
import { DB_URL } from "./helpers/limpieza";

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
 *
 * B7 T5 · Cada prueba corre con el candado de la configuración global (tarifas, envío gratis,
 * datos bancarios, categorías del menú; tests/helpers/candado.ts): compartido por omisión y
 * exclusivo en la spec que la cambia por el panel, con `test.use({ configGlobal: "exclusivo" })`.
 * Así sus cambios no le caen a media compra a las pruebas de los otros workers. Una conexión
 * por worker; sin la base local (no hay nada que cuidar) las pruebas corren sin candado.
 */
/**
 * B7-quater · Cada acción del panel termina con una recarga dura (`window.location.reload()`, el arreglo
 * del bug de Next #86055 en useAccionPanel y sus copias). Si la prueba navega (`goto` o `reload`) cuando la
 * base ya cambió pero la respuesta de la acción todavía no llega al navegador, esa recarga corta la
 * navegación de la prueba: «interrupted by another navigation» o «net::ERR_ABORTED; maybe frame was
 * detached?» (CI nocturno 51145464406, preventa-variantes.dinero:185). No es un error de la tienda web: la
 * dueña vería la página recargada. Aquí se espera a que la navegación pendiente termine y se navega otra
 * vez, UNA sola vez; si vuelve a fallar, el error sale tal cual.
 *  - «interrupted by another navigation»: la otra navegación ya hizo commit; basta su `load`
 *    (`waitForLoadState`).
 *  - «net::ERR_ABORTED … maybe frame was detached?»: la navegación que la cortó (o la propia, que sigue
 *    viva) todavía no hace commit y el documento viejo sigue «cargado», así que `waitForLoadState`
 *    regresaría al instante y el reintento chocaría otra vez: se espera el SIGUIENTE evento `load`.
 * Las dos esperas tienen tope (el runner no pone `navigationTimeout`) para no tapar el error original.
 *
 * Se aplica al prototipo de Page (una vez por worker, en `navegacionReintentable`) para que también cubra
 * las páginas que las pruebas abren con `browser.newContext()` o `context.newPage()`, no solo el fixture
 * `page`.
 */
const NAVEGACION_CORTADA = /interrupted by another navigation|net::ERR_ABORTED|frame was detached/;
const ESPERA_RECARGA_MS = 15_000;
const MARCA_REINTENTO = Symbol.for("saskesita.navegacionReintentable");

function reintentarNavegacionCortada(proto: object) {
  const p = proto as Record<string | symbol, unknown>;
  if (p[MARCA_REINTENTO]) return;
  p[MARCA_REINTENTO] = true;
  for (const nombre of ["goto", "reload"] as const) {
    const original = p[nombre] as (this: Page, ...args: unknown[]) => Promise<unknown>;
    p[nombre] = async function (this: Page, ...args: unknown[]) {
      try {
        return await original.apply(this, args);
      } catch (e) {
        // Solo la primera línea: el resto es el «Call log» de Playwright.
        const primera = e instanceof Error ? e.message.split("\n")[0] : "";
        if (!NAVEGACION_CORTADA.test(primera) || this.isClosed()) throw e;
        if (primera.includes("interrupted by another navigation")) {
          await this.waitForLoadState("load", { timeout: ESPERA_RECARGA_MS }).catch(() => {});
        } else {
          await this.waitForEvent("load", { timeout: ESPERA_RECARGA_MS }).catch(() => {});
        }
        return await original.apply(this, args);
      }
    };
  }
}

export const test = base.extend<
  { configGlobal: ModoCandado; candadoConfig: void },
  { conexionCandados: Client | null; navegacionReintentable: void }
>({
  configGlobal: ["compartido", { option: true }],

  navegacionReintentable: [
    async ({ browser }, usar) => {
      const contexto = await browser.newContext();
      try {
        reintentarNavegacionCortada(Object.getPrototypeOf(await contexto.newPage()));
      } finally {
        await contexto.close();
      }
      await usar();
    },
    { scope: "worker", auto: true },
  ],

  conexionCandados: [
    async ({}, usar) => {
      let c: Client | null = new Client({ connectionString: DB_URL });
      // Si la base se cae a media corrida, la prueba lo dice al pedir el candado (no tumba al worker).
      c.on("error", () => {});
      try {
        await c.connect();
      } catch {
        c = null;
      }
      // Fuera de una prueba (asegurarConfig() en un beforeAll), conCandadoConfig() le pide más tiempo
      // al gancho en curso antes de esperar detrás de un exclusivo (tests/helpers/candado.ts).
      fijarConexionCandados(c, () => base.info());
      await usar(c);
      fijarConexionCandados(null);
      await c?.end().catch(() => {});
    },
    { scope: "worker", auto: true },
  ],

  candadoConfig: [
    async ({ conexionCandados, configGlobal }, usar) => {
      if (!conexionCandados) {
        if (configGlobal === "exclusivo") {
          throw new Error(`Sin la base local (${DB_URL.replace(/:[^:@/]*@/, ":***@")}) no hay candado de la configuración.`);
        }
        await usar();
        return;
      }
      const soltar = await tomarCandadoConfig(conexionCandados, configGlobal);
      try {
        await usar();
      } finally {
        await soltar();
      }
    },
    // Espera aparte del tiempo de la prueba: el exclusivo espera a la prueba más larga en curso.
    { auto: true, timeout: ESPERA_CANDADO_MS },
  ],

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

/**
 * E2E · roles en el panel: los BOTONES y lo que se pinta (B7 T6; Panel 13,
 * Postventa 10). B1 T6 (acceso-personal.dinero.spec.ts) ya prueba el menú de
 * cada rol y que las direcciones ajenas lo regresan a /panel; aquí se mira lo
 * que hay dentro de las páginas que SÍ abre cada rol:
 *  - la auxiliar no ve «Reembolsos» (ni en el menú, ni en «Hoy», ni en el
 *    detalle) ni la CLABE de una clienta, aunque haya un reembolso por
 *    transferir;
 *  - la auxiliar no ve «✕ Cancelar pedido» en un pedido con pago, ni la ficha
 *    «Cancelar pedido» en uno en camino;
 *  - el almacén solo tiene «Hoy» e «Inventario»: ningún enlace de la página
 *    lleva a otra sección.
 * La administradora (sesión compartida de tests/.auth/admin.json) es el
 * control: en las mismas páginas ella sí lo ve. La auxiliar y el almacén se
 * crean con `crearAdmin()` y entran por la pantalla con su propia IP
 * (`nuevoContexto`, R14). Todo lo sembrado lleva la MARCA.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { pedir, sql, type PedidoCreado } from "./helpers/pedido-y-pago";
import { aPorTransferir, CLABE_PRUEBA, compensacionEsperando } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

/** Toda acción del panel recarga sola (bug de Next #86055): el goto se reintenta si choca con ella. */
async function irA(page: Page, ruta: string): Promise<void> {
  await expect(async () => {
    await page.goto(ruta);
  }).toPass({ timeout: 15_000 });
}

/** Todo el HTML de la página (también lo oculto: la barra del celular y el menú «Más»). */
const html = (page: Page) => page.content();

/**
 * B7-bis T2: el texto de la página (también lo oculto), sin scripts ni estilos. El panel nunca
 * pinta la CLABE completa, solo «CLABE terminada en 7899»: buscar la completa no probaba nada.
 * En el HTML no sirve buscar los 4 últimos (un UUID puede llevar «7899»); en el texto sí.
 */
const texto = (page: Page) =>
  page.evaluate(() => {
    const copia = document.body.cloneNode(true) as HTMLElement;
    copia.querySelectorAll("script, style").forEach((n) => n.remove());
    return copia.textContent ?? "";
  });
/** Los 4 últimos de la CLABE sueltos (ni dentro de otro número ni el número de un pedido). */
const ULTIMOS4 = new RegExp(`(?<![\\d#])${CLABE_PRUEBA.slice(-4)}(?!\\d)`);

/** Las rutas de todos los enlaces internos de la página, sin repetir. */
async function rutasDeEnlaces(page: Page): Promise<string[]> {
  const rutas = await page
    .locator("a[href]")
    .evaluateAll((as) => as.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
  return [...new Set(rutas)].sort();
}

test.describe("E2E · roles en el panel: lo que ve cada quien", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Un pedido de una pieza, pagado; con `enCamino`, además enviado con su guía. */
  async function pagado(precio: number, enCamino = false): Promise<PedidoCreado> {
    const v = await crearVariante({ precio, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);
    if (enCamino) {
      await sql("update public.pedidos set estado = 'enviado', guia_tracking = $2 where id = $1", [
        p.id,
        `${MARCA}-ROLES`,
      ]);
    }
    return p;
  }

  test("la auxiliar no ve «Reembolsos» ni la CLABE de la clienta, y no cancela un pedido con pago ni en camino", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    // Un reembolso por transferir con la CLABE de la clienta (le llegó por WhatsApp).
    const { p: conReembolso, compensacionId } = await compensacionEsperando(jefa, 470);
    await aPorTransferir(jefa, compensacionId);
    const conPago = await pagado(520);
    const enCamino = await pagado(540, true);

    // Control: la administradora sí lo ve.
    await irA(page, "/panel");
    await expect(
      page.getByRole("navigation", { name: "Secciones del panel" }).getByRole("link", { name: /^Reembolsos/ }),
    ).toBeVisible();
    await expect(page.locator('[data-tarjeta="dinero"]')).toBeVisible();
    await irA(page, `/panel/pedidos/${conReembolso.id}`);
    await expect(page.getByRole("heading", { name: "Compensaciones" })).toBeVisible();
    // Control de la CLABE: ella sí ve sus 4 últimos en Reembolsos, y `texto` los encuentra.
    await irA(page, `/panel/reembolsos?pestana=por-transferir&pedido=${conReembolso.id}`);
    await expect(
      page.getByRole("article", { name: `Pedido #${conReembolso.numero.replace(/^#+/, "")}` }),
    ).toContainText(`CLABE terminada en ${CLABE_PRUEBA.slice(-4)}`);
    expect(await texto(page)).toMatch(ULTIMOS4);
    await irA(page, `/panel/pedidos/${conPago.id}`);
    await expect(
      page.getByRole("region", { name: "Cancelar pedido" }).getByRole("button", { name: "✕ Cancelar pedido" }),
    ).toBeVisible();
    await irA(page, `/panel/pedidos/${enCamino.id}`);
    const fichaJefa = page.getByRole("region", { name: "Cancelar pedido" });
    await expect(fichaJefa.getByRole("button", { name: "✕ Cancelar pedido" })).toBeVisible();
    await expect(fichaJefa.getByRole("link", { name: "Reembolsos" })).toBeVisible();

    const aux = await crearAdmin("auxiliar");
    const ctx = await nuevoContexto(browser);
    const pg = await ctx.newPage();
    try {
      await entrarPorPantalla(pg, aux.email, aux.password);

      // «Hoy»: ni la sección en el menú ni la tarjeta del dinero; ningún enlace a Reembolsos.
      await irA(pg, "/panel");
      await expect(pg.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();
      await expect(pg.getByRole("link", { name: /Reembolsos/ })).toHaveCount(0);
      await expect(pg.locator('[data-tarjeta="dinero"]')).toHaveCount(0);
      await expect(pg.locator('[data-tarjeta="esperando_eleccion"]')).toHaveCount(0);
      expect((await rutasDeEnlaces(pg)).filter((r) => r.startsWith("/panel/reembolsos"))).toEqual([]);
      expect(await html(pg)).not.toContain(CLABE_PRUEBA);
      expect(await texto(pg)).not.toMatch(ULTIMOS4);

      // El pedido del reembolso: sin «Compensaciones», sin la CLABE y sin enlaces a Reembolsos.
      await irA(pg, `/panel/pedidos/${conReembolso.id}`);
      await expect(pg.getByRole("heading", { level: 1, name: `Pedido #${conReembolso.numero.replace(/^#+/, "")}` })).toBeVisible();
      await expect(pg.getByRole("heading", { name: "Compensaciones" })).toHaveCount(0);
      expect((await rutasDeEnlaces(pg)).filter((r) => r.startsWith("/panel/reembolsos"))).toEqual([]);
      const detalle = await html(pg);
      expect(detalle).not.toContain(CLABE_PRUEBA);
      expect(detalle).not.toMatch(/CLABE/i);
      expect(await texto(pg)).not.toMatch(ULTIMOS4);

      // Si escribe la dirección de Reembolsos, regresa a «Hoy» sin ver la CLABE.
      await irA(pg, "/panel/reembolsos?pestana=por-transferir");
      await expect(pg).toHaveURL(/\/panel$/);
      expect(await html(pg)).not.toContain(CLABE_PRUEBA);
      expect(await texto(pg)).not.toMatch(ULTIMOS4);

      // Con pago: la ficha dice que solo la administradora cancela, sin el botón.
      await irA(pg, `/panel/pedidos/${conPago.id}`);
      const ficha = pg.getByRole("region", { name: "Cancelar pedido" });
      await expect(
        ficha.getByText("Este pedido tiene pagos aprobados: solo la administradora puede cancelarlo."),
      ).toBeVisible();
      await expect(pg.getByRole("button", { name: "✕ Cancelar pedido" })).toHaveCount(0);

      // En camino: ni la ficha «Cancelar pedido» (ni su enlace a Reembolsos).
      await irA(pg, `/panel/pedidos/${enCamino.id}`);
      await expect(pg.getByRole("heading", { level: 1, name: `Pedido #${enCamino.numero.replace(/^#+/, "")}` })).toBeVisible();
      await expect(pg.getByRole("region", { name: "Cancelar pedido" })).toHaveCount(0);
      await expect(pg.getByRole("button", { name: /Cancelar/ })).toHaveCount(0);
      await expect(pg.getByRole("link", { name: /Reembolsos/ })).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });

  test("el almacén solo tiene «Hoy» e «Inventario»: ningún enlace lleva a otra sección", async ({ browser }) => {
    test.setTimeout(120_000);
    // Algo que el almacén sí atiende (stock bajo) y algo que no (un pedido pagado por preparar).
    await crearVariante({ precio: 310, stock: 1, nombre: `${MARCA} Stock bajo del almacén` });
    await pagado(330);

    const almacen = await crearAdmin("almacen");
    const ctx = await nuevoContexto(browser);
    const pg = await ctx.newPage();
    try {
      await entrarPorPantalla(pg, almacen.email, almacen.password);
      await irA(pg, "/panel");
      await expect(pg.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();

      // Sus tarjetas: solo la de Catálogo (stock bajo y «Avísame»), y lleva a Inventario.
      // B7 T7: acotado a `main` y con espera. Mientras React revela el streaming de la página
      // (panel/loading.tsx) deja una copia OCULTA del contenido (`#S:0`, fuera de `main`): leer
      // todos los `[data-tarjeta]` de una vez la contaba dos veces (visto en la corrida completa).
      const tarjetas = pg.locator("main [data-tarjeta]");
      await expect(tarjetas).toHaveCount(1);
      await expect(tarjetas).toHaveAttribute("data-tarjeta", "catalogo");
      await expect(tarjetas).toContainText("con stock bajo");
      await expect(pg.getByRole("link", { name: "Ver: Catálogo" })).toHaveAttribute("href", "/panel/inventario");

      // Ningún enlace de la página (menú, barra del celular, «Más» y tarjetas) sale de Hoy e Inventario.
      const fuera = (await rutasDeEnlaces(pg)).filter((r) => r.startsWith("/panel") && !["/panel", "/panel/inventario"].includes(r));
      expect(fuera).toEqual([]);

      // En Inventario, lo mismo.
      await irA(pg, "/panel/inventario");
      await expect(pg.getByRole("heading", { level: 1 })).toBeVisible();
      const fueraInv = (await rutasDeEnlaces(pg)).filter(
        (r) => r.startsWith("/panel") && !["/panel", "/panel/inventario"].includes(r),
      );
      expect(fueraInv).toEqual([]);
    } finally {
      await ctx.close();
    }
  });
});

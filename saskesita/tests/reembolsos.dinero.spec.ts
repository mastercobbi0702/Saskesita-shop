/**
 * E2E · «Reembolsos y créditos» (3j, spec §8.2). Lectura: la pestaña, la
 * tarjeta con su motivo y monto, la CLABE enmascarada y axe sin violaciones.
 * La Tarea 7 agrega aquí el flujo completo del reembolso.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { aPorTransferir, CLABE_PRUEBA, compensacionEsperando } from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Reembolsos y créditos", () => {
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

  test("Esperando elección muestra la tarjeta de la cancelación con su motivo", async ({ page }) => {
    const { p } = await compensacionEsperando(jefa);
    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("link", { name: "Esperando elección" })).toHaveAttribute("aria-current", "page");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText("Cancelamos un pedido pagado");
    await expect(tarjeta).toContainText("Esperando su elección");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Por transferir enseña solo los últimos 4 dígitos de la CLABE", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 455);
    await aPorTransferir(jefa, compensacionId);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("terminada en 7899");
    await expect(tarjeta).toContainText("Ana Pérez");
    await expect(page.locator("main")).not.toContainText(CLABE_PRUEBA);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Las ocho pestañas cargan sin error y una página basura cae en la primera", async ({ page }) => {
    for (const pestana of [
      "por-transferir", "esperando-eleccion", "propuestas", "creditos-pendientes",
      "por-atender", "sistema-anterior", "devoluciones", "historial",
    ]) {
      const r = await page.goto(`/panel/reembolsos?pestana=${pestana}`);
      expect(r?.status(), pestana).toBe(200);
      await expect(page.getByRole("heading", { name: "Reembolsos y créditos" }), pestana).toBeVisible();
      await expect(page.getByText("No se pudo cargar esta lista"), pestana).toHaveCount(0);
    }
    const r = await page.goto("/panel/reembolsos?pestana=historial&pagina=Infinity");
    expect(r?.status()).toBe(200);
    await expect(page.getByText("No se pudo cargar esta lista")).toHaveCount(0);
  });
});

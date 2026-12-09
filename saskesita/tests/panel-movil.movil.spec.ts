/**
 * E2E · panel en el celular (spec panel-hoy §2), WebKit con el perfil de
 * iPhone 13 (390 px): barra inferior de 5 botones de 44 px, sin scroll
 * horizontal, `viewport-fit=cover` para la zona segura, «Más» con el foco
 * adentro y de regreso al cerrar, y la relectura al volver a la pestaña.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Panel en el celular", () => {
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test("barra de 5 botones de 44 px, sin scroll horizontal y con la zona segura", async ({ page }) => {
    await page.goto("/panel");
    const barra = page.getByRole("navigation", { name: "Barra del panel" });
    await expect(barra).toBeVisible();
    const botones = [
      barra.getByRole("link", { name: "Hoy", exact: true }),
      barra.getByRole("link", { name: /^Comprobantes/ }),
      barra.getByRole("link", { name: "Pedidos", exact: true }),
      barra.getByRole("link", { name: "Preventas", exact: true }),
      barra.getByRole("button", { name: "Más", exact: true }),
    ];
    for (const b of botones) {
      const caja = await b.boundingBox();
      expect(caja?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(caja?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
    await expect(page.getByRole("navigation", { name: "Secciones del panel" })).toBeHidden();
  });

  test("«Más» abre el cajón con el foco adentro y lo regresa al cerrar con Escape", async ({ page }) => {
    await page.goto("/panel");
    const mas = page.getByRole("button", { name: "Más", exact: true });
    await mas.click();
    const cajon = page.getByRole("dialog", { name: "Más secciones" });
    await expect(cajon).toBeVisible();
    await expect(cajon).toHaveAttribute("aria-modal", "true");
    await expect(cajon.getByRole("button", { name: "Cerrar" })).toBeFocused();
    await expect(cajon.getByRole("link", { name: "Configuración", exact: true })).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(cajon).toBeHidden();
    await expect(mas).toBeFocused();
  });

  test("al volver a la pestaña relee el panel, sin sondeo", async ({ page }) => {
    await page.goto("/panel");
    await page.waitForLoadState("networkidle");
    const relectura = page.waitForRequest((r) => r.headers()["rsc"] === "1", { timeout: 10_000 });
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await relectura;
  });
});

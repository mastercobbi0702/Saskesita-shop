import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";

/** Reportes gana «Ventas por mes» (spec panel-hoy §1, «Métricas»). Proyecto `admin`, solo lectura. */
test("Reportes muestra las ventas por mes y por tipo", async ({ page }) => {
  await page.goto("/panel/reportes");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Ventas por mes" })).toBeVisible();
  await expect(
    main.getByRole("table", { name: "Ventas por mes y por tipo" }).or(main.getByText("Todavía no hay ventas.")),
  ).toBeVisible();
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations).toEqual([]);
});

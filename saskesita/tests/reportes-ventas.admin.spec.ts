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

/** «$1,234.56» → centavos. */
const centavos = (texto: string) => Math.round(Number(texto.replace(/[$,]/g, "")) * 100);

/** B7 T6 (M7): «Total vendido» separa «Productos» y «Envío», y las dos cifras suman el total al centavo. */
test("«Total vendido» muestra productos y envío, y suman el total", async ({ page }) => {
  await page.goto("/panel/reportes");
  const tarjeta = page
    .getByRole("main")
    .locator("div")
    .filter({ has: page.getByText("Total vendido", { exact: true }) })
    .last();
  const total = await tarjeta.locator("p").nth(1).innerText();
  const pie = await tarjeta.locator("p").nth(2).innerText();
  const m = pie.match(/^Productos (\$[\d,]+\.\d{2}) · Envío (\$[\d,]+\.\d{2})$/);
  expect(m, `pie de «Total vendido»: ${pie}`).not.toBeNull();
  expect(centavos(m![1]) + centavos(m![2])).toBe(centavos(total));
});

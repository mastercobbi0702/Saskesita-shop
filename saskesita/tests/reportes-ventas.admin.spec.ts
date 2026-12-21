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

/** «$1,234.56» (o «−$50.00») → centavos. */
const aCentavos = (texto: string) => Math.round(Number(texto.replace(/[$,−]/g, "")) * 100);

/** La tarjeta de Reportes con esa etiqueta: su valor y su pie. */
async function tarjeta(page: import("@playwright/test").Page, etiqueta: string) {
  const t = page
    .getByRole("main")
    .locator("div")
    .filter({ has: page.getByText(etiqueta, { exact: true }) })
    .last();
  return { valor: await t.locator("p").nth(1).innerText(), pie: await t.locator("p").nth(2).innerText() };
}

/**
 * B7 T6 (M7) y B7-bis T1 (5; FX-07/3): las cifras cuadran entre sí. El pie de «Total vendido» separa
 * «Productos» y «Envío» (y las reclamaciones, si hay) y suman el total al centavo. «Devuelto» va
 * aparte y no se suma (revisión de T1: sumarlo subía el total con lo que nunca se vendió).
 */
test("«Total vendido» = productos + envío − reclamaciones, y «Devuelto» va aparte", async ({ page }) => {
  await page.goto("/panel/reportes");
  const total = await tarjeta(page, "Total vendido");
  const m = total.pie.match(/^Productos (\$[\d,]+\.\d{2}) · Envío (\$[\d,]+\.\d{2})(?: · Reclamaciones (−\$[\d,]+\.\d{2}))?$/);
  expect(m, `pie de «Total vendido»: ${total.pie}`).not.toBeNull();
  expect(aCentavos(m![1]) + aCentavos(m![2]) - (m![3] ? aCentavos(m![3]) : 0)).toBe(aCentavos(total.valor));
  // Revisión de T1 (ronda 2): también lo que falta transferir o elegir (ESTADOS_DEVUELTO).
  const devuelto = await tarjeta(page, "Devuelto o por devolver");
  expect(devuelto.valor).toMatch(/^\$[\d,]+\.\d{2}$/);
  expect(devuelto.pie).toBe("Reembolsos y saldo a favor de cualquier pedido, ya dados o pendientes; no se suma al total");
  await expect(page.getByRole("main").getByText("Neto", { exact: true })).toHaveCount(0);
  // Ningún reporte se quedó sin cargar (las «Alertas del panel» del layout son otra cosa).
  await expect(page.getByRole("main").getByRole("alert").filter({ hasText: "No se pudieron cargar" })).toHaveCount(0);
});

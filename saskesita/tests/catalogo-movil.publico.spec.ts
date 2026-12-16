import { test, expect } from "./fixtures";

/**
 * Catálogo en el celular (Sección 6 §2.2 y §4.1), a 390×844 con las cookies
 * ya respondidas. Corre sobre el seed: verifica pertenencia y comportamiento,
 * nunca la posición de un producto (§4.3, regla 3).
 */
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("saskesita_cookies_v1", "esenciales"));
});

const estado = (page: import("@playwright/test").Page) => page.locator("main p[role=status]");

test.describe("Catálogo en el celular (390×844)", () => {
  test("la primera tarjeta queda arriba del pliegue (y < 500)", async ({ page }) => {
    await page.goto("/catalogo");
    const caja = await page.locator('main a[href^="/producto/"]').first().boundingBox();
    expect(caja).not.toBeNull();
    expect(caja!.y).toBeLessThan(500);
  });

  test("los resúmenes muestran «Filtros (0)» y el orden por omisión", async ({ page }) => {
    await page.goto("/catalogo");
    await expect(page.locator("summary", { hasText: "Filtros" })).toHaveText("Filtros (0)");
    await expect(page.locator("summary", { hasText: "Ordenar" })).toHaveText("Ordenar: Más recientes");
  });

  test("«Filtros» se abre, sigue abierto después de elegir y marca la opción", async ({ page }) => {
    await page.goto("/catalogo");
    const filtros = page.locator("details", { has: page.locator("summary", { hasText: "Filtros" }) });
    await filtros.locator("summary").click();
    await expect(filtros).toHaveAttribute("open", "");
    const antes = await estado(page).textContent();

    const opcion = filtros.getByRole("group", { name: "Categoría" }).getByRole("link").first();
    const nombre = (await opcion.textContent())!.replace(/\d+\s*$/, "").trim();
    await opcion.click();

    await expect(page).toHaveURL(/categoria=/);
    await expect(filtros).toHaveAttribute("open", "");
    await expect(filtros.locator("summary")).toHaveText("Filtros (1)");
    await expect(filtros.locator('a[aria-current="true"]')).toContainText(nombre);
    await expect(estado(page)).not.toHaveText(antes!);
  });

  test("pestañas: «Todo» lleva aria-current y «Preventas» cambia la URL", async ({ page }) => {
    await page.goto("/catalogo");
    const pestanas = page.getByRole("navigation", { name: "Tipo de producto" });
    await expect(pestanas.getByRole("link", { name: "Todo" })).toHaveAttribute("aria-current", "page");
    await pestanas.getByRole("link", { name: "Preventas" }).click();
    await expect(page).toHaveURL(/\/catalogo\?preventa=1$/);
    await expect(pestanas.getByRole("link", { name: "Preventas" })).toHaveAttribute("aria-current", "page");
  });

  test("al quitar un chip, el foco va a #resultados", async ({ page }) => {
    await page.goto("/catalogo?categoria=figuras");
    await page.getByRole("link", { name: "Quitar filtro: Figuras" }).click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.locator("#resultados")).toBeFocused();
  });

  test("«Limpiar todo» conserva la pestaña", async ({ page }) => {
    await page.goto("/catalogo?preventa=1&categoria=no-existe");
    await page.getByRole("link", { name: "Limpiar todo" }).click();
    await expect(page).toHaveURL(/\/catalogo\?preventa=1$/);
  });
});

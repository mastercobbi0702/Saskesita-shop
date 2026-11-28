import { test, expect } from "./fixtures";

/**
 * Encabezado persistente (Sección 6 · E5). Header y Footer viven en el layout
 * `(tienda)`: al navegar entre páginas el <header> es el MISMO nodo (no se
 * vuelve a montar ni desaparece mientras carga la página siguiente).
 */
test.describe("Encabezado de la tienda", () => {
  test("persiste al navegar (mismo nodo)", async ({ page }) => {
    await page.goto("/");
    const encabezado = await page.locator("header").first().elementHandle();
    await page
      .getByRole("navigation", { name: "Categorías" })
      .getByRole("link", { name: "Catálogo" })
      .click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await encabezado!.evaluate((h) => h.isConnected)).toBe(true);
  });

  test("hay un solo <main id=contenido> por página", async ({ page }) => {
    for (const ruta of ["/", "/catalogo", "/ayuda", "/carrito"]) {
      await page.goto(ruta);
      await expect(page.locator("main#contenido"), ruta).toHaveCount(1);
    }
  });
});

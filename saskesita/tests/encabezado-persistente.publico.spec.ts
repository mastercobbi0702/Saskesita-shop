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

test.describe("Encabezado en el celular", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page }) => {
    // Pre-acepta el banner de cookies para que no tape los toques.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("saskesita_cookies_v1", "1");
      } catch {
        /* sin almacenamiento: el banner solo estorba visualmente */
      }
    });
  });

  test("el panel de búsqueda se cierra al volver atrás", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("main").getByRole("link", { name: "Ver catálogo" }).click();
    await expect(page).toHaveURL(/\/catalogo$/);
    const lupa = page.getByRole("banner").locator("button[aria-expanded]");
    await lupa.click();
    await expect(lupa).toHaveAttribute("aria-expanded", "true");
    await page.goBack();
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(lupa).toHaveAttribute("aria-expanded", "false");
  });

  test("el menú se cierra al volver atrás y libera el scroll", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("main").getByRole("link", { name: "Ver catálogo" }).click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await page.getByRole("button", { name: "Abrir menú" }).click();
    await expect(page.getByRole("dialog", { name: "Menú" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByRole("dialog", { name: "Menú" })).toBeHidden();
    expect(await page.evaluate(() => document.body.style.overflow)).toBe("");
  });

  test("el panel de búsqueda se cierra al entrar a una tarjeta", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const lupa = page.getByRole("banner").locator("button[aria-expanded]");
    await lupa.click();
    await expect(lupa).toHaveAttribute("aria-expanded", "true");
    await page.getByRole("main").locator('a[href^="/producto/"]').first().click();
    await expect(page).toHaveURL(/\/producto\//);
    await expect(lupa).toHaveAttribute("aria-expanded", "false");
  });

  test("en /catalogo el buscador muestra lo que se buscó", async ({ page }) => {
    await page.goto("/catalogo?q=sakura");
    await page.getByRole("banner").locator("button[aria-expanded]").click();
    await expect(
      page.getByRole("textbox", { name: "Buscar productos" }).filter({ visible: true }),
    ).toHaveValue("sakura");
  });
});

test.describe("Buscador sin JavaScript (escritorio)", () => {
  test.use({ javaScriptEnabled: false });

  test("envía un formulario GET a /catalogo", async ({ page }) => {
    await page.goto("/");
    const campo = page.getByRole("textbox", { name: "Buscar productos" });
    await campo.fill("blind box");
    await campo.press("Enter");
    await expect(page).toHaveURL(/\/catalogo\?q=blind\+box$/);
  });
});

import { test, expect } from "./fixtures";

/**
 * Página de inicio (`/`): hero, CTA "Ver catálogo", secciones de productos
 * (Novedades / Por categoría / En preventa), tarjetas y franja de confianza.
 *
 * Solo navegación / presencia / imágenes reales. No crea datos.
 */
test.describe("Inicio público (/)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("carga y muestra el hero con su título principal", async ({ page }) => {
    // El <h1> del hero mezcla texto y un <em>, así que comprobamos por trozos.
    const hero = page.getByRole("heading", { level: 1 });
    await expect(hero).toBeVisible();
    await expect(hero).toContainText("atesoran");
    await expect(hero).toContainText("cariño");
  });

  test("el logo del header carga de verdad (imagen real)", async ({ page }) => {
    const logo = page.getByRole("img", { name: /Saskesita/i }).first();
    await expect(logo).toBeVisible();
    const ok = await logo.evaluate(
      (e) =>
        (e as HTMLImageElement).complete &&
        (e as HTMLImageElement).naturalWidth > 0,
    );
    expect(ok).toBeTruthy();
  });

  test('el CTA "Ver catálogo" enlaza a /catalogo y navega', async ({
    page,
  }) => {
    const cta = page.getByRole("link", { name: "Ver catálogo" });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("href", "/catalogo");

    await cta.click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();
  });

  test("muestra las secciones Novedades, Por categoría y En preventa", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Novedades" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Por categoría" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "En preventa" }),
    ).toBeVisible();
  });

  test("las tarjetas de la sección Novedades llevan a una ficha /producto/…", async ({
    page,
  }) => {
    const seccion = page.locator("section", {
      has: page.getByRole("heading", { name: "Novedades" }),
    });
    const tarjetas = seccion.locator('a[href^="/producto/"]');
    await expect(tarjetas.first()).toBeVisible();
    expect(await tarjetas.count()).toBeGreaterThan(0);

    const href = await tarjetas.first().getAttribute("href");
    expect(href).toMatch(/^\/producto\/.+/);

    await tarjetas.first().click();
    await expect(page).toHaveURL(/\/producto\/.+/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test('los enlaces de "Por categoría" apuntan a /catalogo?categoria=…', async ({
    page,
  }) => {
    const seccion = page.locator("section", {
      has: page.getByRole("heading", { name: "Por categoría" }),
    });
    const enlaces = seccion.locator('a[href^="/catalogo?categoria="]');
    const total = await enlaces.count();
    expect(total).toBeGreaterThan(0);

    for (let i = 0; i < total; i++) {
      const href = await enlaces.nth(i).getAttribute("href");
      expect(href).toMatch(/^\/catalogo\?categoria=[a-z0-9-]+$/);
    }

    // Navegación real del primer enlace de categoría.
    const primero = enlaces.first();
    const hrefPrimero = await primero.getAttribute("href");
    await primero.click();
    await expect(page).toHaveURL(new RegExp(hrefPrimero!.replace("?", "\\?")));
  });

  test("la franja de confianza está presente", async ({ page }) => {
    await expect(page.getByText("Envío a todo México")).toBeVisible();
    await expect(page.getByText("Pagos seguros")).toBeVisible();
    await expect(page.getByText("Atención cercana")).toBeVisible();
  });
});

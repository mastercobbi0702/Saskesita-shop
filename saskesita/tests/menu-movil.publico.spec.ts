import { test, expect } from "./fixtures";

/**
 * Menú hamburguesa MÓVIL del header (`MenuMovil`):
 *
 *  - En `<md` la barra de categorías de escritorio se oculta y aparece la
 *    hamburguesa (aria-label "Abrir menú"), que abre un drawer (role dialog,
 *    aria-label "Menú") con Catálogo, las categorías reales, Preventas y los
 *    accesos a Favoritos / Mi cuenta / Ayuda.
 *  - Cierra con Escape, con el botón ✕ ("Cerrar menú"), tocando el fondo y al
 *    hacer clic en un enlace. Mientras está abierto bloquea el scroll del body.
 *  - En escritorio (`md+`) la hamburguesa NO se ve y la barra de categorías
 *    sigue igual (esa parte la cubren los specs de navegación).
 *
 * OJO selector: la hamburguesa solo lleva `aria-expanded` cuando está ABIERTA
 * (con `aria-haspopup="dialog"` siempre), porque buscador.publico.spec.ts
 * localiza la lupa como el ÚNICO `button[aria-expanded]` del header.
 *
 * Solo presencia, aperturas/cierres y navegación real. No crea datos.
 */

test.describe("Menú móvil (viewport de teléfono)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test.beforeEach(async ({ page }) => {
    // Pre-acepta el banner de cookies (z-[100], por encima del drawer) para
    // que no intercepte los taps; mismo patrón que auth.setup.ts.
    await page.addInitScript(() => {
      try {
        localStorage.setItem("saskesita_cookies_v1", "1");
      } catch {
        /* sin storage */
      }
    });
    await page.goto("/");
  });

  test("la hamburguesa es visible y la barra de categorías de escritorio no", async ({
    page,
  }) => {
    await expect(
      page.getByRole("button", { name: "Abrir menú" }),
    ).toBeVisible();

    // La nav de categorías del header queda oculta en móvil (vive en el drawer).
    await expect(
      page.getByRole("navigation", { name: "Categorías" }),
    ).toBeHidden();

    // Guardia de regresión para buscador.publico.spec.ts: con el menú cerrado,
    // la lupa sigue siendo el ÚNICO button[aria-expanded] del header.
    await expect(
      page.getByRole("banner").locator("button[aria-expanded]"),
    ).toHaveCount(1);
  });

  test("abre el drawer con sus enlaces, marca aria-expanded y bloquea el scroll", async ({
    page,
  }) => {
    const hamburguesa = page.getByRole("button", { name: "Abrir menú" });
    await hamburguesa.click();

    await expect(hamburguesa).toHaveAttribute("aria-expanded", "true");

    const drawer = page.getByRole("dialog", { name: "Menú" });
    await expect(drawer).toBeVisible();

    // El foco queda en el botón de cerrar (primer control del panel).
    await expect(
      drawer.getByRole("button", { name: "Cerrar menú" }),
    ).toBeFocused();

    // Enlaces principales con su href correcto.
    await expect(drawer.getByRole("link", { name: "Catálogo" })).toHaveAttribute(
      "href",
      "/catalogo",
    );
    await expect(
      drawer.getByRole("link", { name: "Preventas" }),
    ).toHaveAttribute("href", "/catalogo?preventa=1");

    // Las categorías reales de la base, con el mismo href que en escritorio.
    const categorias = drawer.locator('a[href^="/catalogo?categoria="]');
    const total = await categorias.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) {
      const href = await categorias.nth(i).getAttribute("href");
      expect(href).toMatch(/^\/catalogo\?categoria=[a-z0-9-]+$/);
    }

    // Accesos a Favoritos / Mi cuenta / Ayuda.
    await expect(
      drawer.getByRole("link", { name: "Favoritos" }),
    ).toHaveAttribute("href", "/favoritos");
    await expect(
      drawer.getByRole("link", { name: "Mi cuenta" }),
    ).toHaveAttribute("href", "/cuenta");
    await expect(drawer.getByRole("link", { name: "Ayuda" })).toHaveAttribute(
      "href",
      "/ayuda",
    );

    // Con el drawer abierto, el scroll del body queda bloqueado.
    const overflow = await page.evaluate(() => document.body.style.overflow);
    expect(overflow).toBe("hidden");
  });

  test("clic en una categoría navega a /catalogo?categoria=… y cierra el drawer", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Abrir menú" }).click();

    const drawer = page.getByRole("dialog", { name: "Menú" });
    const enlace = drawer.locator('a[href^="/catalogo?categoria="]').first();
    const href = await enlace.getAttribute("href");
    await enlace.click();

    await expect(page).toHaveURL(new RegExp(href!.replace("?", "\\?")));
    await expect(drawer).toBeHidden();
  });

  test("Escape cierra el drawer, libera el scroll y devuelve el foco", async ({
    page,
  }) => {
    const hamburguesa = page.getByRole("button", { name: "Abrir menú" });
    await hamburguesa.click();

    const drawer = page.getByRole("dialog", { name: "Menú" });
    await expect(drawer).toBeVisible();

    await page.keyboard.press("Escape");

    await expect(drawer).toBeHidden();
    await expect(hamburguesa).toBeFocused();
    // El scroll del body vuelve a estar disponible.
    const overflow = await page.evaluate(() => document.body.style.overflow);
    expect(overflow).not.toBe("hidden");
  });

  test("el botón ✕ (Cerrar menú) cierra el drawer", async ({ page }) => {
    await page.getByRole("button", { name: "Abrir menú" }).click();

    const drawer = page.getByRole("dialog", { name: "Menú" });
    await expect(drawer).toBeVisible();

    await drawer.getByRole("button", { name: "Cerrar menú" }).click();

    await expect(drawer).toBeHidden();
    await expect(page.getByRole("button", { name: "Abrir menú" })).toBeFocused();
  });
});

test.describe("Menú móvil (escritorio)", () => {
  // Viewport por defecto del proyecto "publico" (Desktop Chrome, ≥ md).

  test("la hamburguesa NO es visible y la barra de categorías sí", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByRole("button", { name: "Abrir menú" })).toBeHidden();
    await expect(
      page.getByRole("navigation", { name: "Categorías" }),
    ).toBeVisible();
  });
});

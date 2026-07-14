import { test, expect } from "./fixtures";

/**
 * Lista de deseos (favoritos): marcar un producto con ♡ desde el catálogo,
 * verlo reflejado en el ícono del header y en la página /favoritos. Persiste en
 * localStorage (sin sesión), así que cada test corre en un contexto limpio.
 */
test.describe("Lista de deseos (favoritos)", () => {
  test("la página /favoritos vacía muestra su estado vacío", async ({
    page,
  }) => {
    await page.goto("/favoritos");
    await expect(
      page.getByRole("heading", { name: "Mis favoritos" }),
    ).toBeVisible();
    await expect(page.getByText("Aún no tienes favoritos")).toBeVisible();
  });

  test("marcar un producto con ♡ lo agrega y aparece en /favoritos", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();

    // Marca el primer producto como favorito con su botón ♡.
    await page
      .getByRole("button", { name: "Agregar a favoritos" })
      .first()
      .click();

    // El ícono del header pasa a mostrar el conteo y enlaza a /favoritos.
    const favLink = page
      .getByRole("banner")
      .getByRole("link", { name: /Favoritos/ });
    await expect(favLink).toBeVisible();
    await favLink.click();

    await expect(page).toHaveURL(/\/favoritos$/);
    await expect(
      page.getByRole("heading", { name: "Mis favoritos" }),
    ).toBeVisible();
    // La lista contiene al menos un producto (con enlace a su ficha).
    await expect(
      page.locator('main a[href^="/producto/"]').first(),
    ).toBeVisible();
  });

  test("quitar un favorito desde /favoritos lo elimina y baja el contador del header", async ({
    page,
  }) => {
    // Sembramos un favorito desde el catálogo.
    await page.goto("/catalogo");
    await page
      .getByRole("button", { name: "Agregar a favoritos" })
      .first()
      .click();

    const header = page.getByRole("banner");
    // Con 1 favorito, el nombre accesible del enlace incluye el conteo.
    await expect(
      header.getByRole("link", { name: "Favoritos (1)", exact: true }),
    ).toBeVisible();

    // En /favoritos, el ♥ de la tarjeta ahora ofrece quitarlo.
    await page.goto("/favoritos");
    await expect(
      page.locator('main a[href^="/producto/"]').first(),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Quitar de favoritos" })
      .first()
      .click();

    // La tarjeta desaparece y vuelve el estado vacío.
    await expect(page.locator('main a[href^="/producto/"]')).toHaveCount(0);
    await expect(page.getByText("Aún no tienes favoritos")).toBeVisible();
    // El contador del header vuelve a cero (nombre accesible sin conteo).
    await expect(
      header.getByRole("link", { name: "Favoritos", exact: true }),
    ).toBeVisible();
  });

  test("los favoritos persisten tras recargar la página", async ({ page }) => {
    // Marcamos el primer producto del catálogo y anotamos su ficha.
    await page.goto("/catalogo");
    const primera = page.locator('main a[href^="/producto/"]').first();
    const href = await primera.getAttribute("href");
    await page
      .getByRole("button", { name: "Agregar a favoritos" })
      .first()
      .click();

    await page.goto("/favoritos");
    await expect(page.locator(`main a[href="${href}"]`)).toBeVisible();

    // Al recargar, el favorito sigue ahí (persistencia en localStorage del
    // mismo contexto) y el header conserva su conteo.
    await page.reload();
    await expect(page.locator(`main a[href="${href}"]`)).toBeVisible();
    await expect(
      page
        .getByRole("banner")
        .getByRole("link", { name: "Favoritos (1)", exact: true }),
    ).toBeVisible();
  });
});

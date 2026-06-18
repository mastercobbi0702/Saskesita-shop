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
});

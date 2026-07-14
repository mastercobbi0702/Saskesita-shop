import { test, expect } from "./fixtures";

/**
 * Buscador del header (`BuscadorHeader`): al enviar navega a `/catalogo?q=…`
 * (o a `/catalogo` sin query si no hay texto). El catálogo filtra por nombre
 * con `ilike %término%`.
 *
 * Dos variantes de UI:
 *  - Escritorio (md+): campo en línea dentro del header.
 *  - Móvil (<md): botón lupa (único `button` con `aria-expanded` del header)
 *    que despliega un panel; al abrirse, el campo recibe el foco.
 *
 * Los envíos se hacen con Enter (submit del formulario) para no chocar con la
 * ambigüedad de los dos botones "Buscar" (el de escritorio y el de la lupa).
 */

test.describe("Buscador del header (escritorio)", () => {
  test("escribir y enviar navega a /catalogo?q=… y filtra el catálogo", async ({
    page,
  }) => {
    await page.goto("/");

    const campo = page.getByRole("textbox", { name: "Buscar productos" });
    await campo.fill("sakura");
    await campo.press("Enter");

    await expect(page).toHaveURL(/\/catalogo\?q=sakura$/);
    // El catálogo filtró por nombre: la tarjeta de Sakura está en la rejilla.
    await expect(
      page.locator('a[href="/producto/figura-nendoroid-sakura"]').first(),
    ).toBeVisible();
  });

  test("enviar sin texto lleva al catálogo completo (sin query)", async ({
    page,
  }) => {
    await page.goto("/");

    const campo = page.getByRole("textbox", { name: "Buscar productos" });
    await campo.press("Enter");

    // Sin texto no se agrega `?q=`: catálogo completo.
    await expect(page).toHaveURL(/\/catalogo$/);
  });

  test("la búsqueda codifica los caracteres especiales en la URL", async ({
    page,
  }) => {
    await page.goto("/");

    const campo = page.getByRole("textbox", { name: "Buscar productos" });
    await campo.fill("blind box");
    await campo.press("Enter");

    // El espacio viaja codificado (encodeURIComponent → %20).
    await expect(page).toHaveURL(/\/catalogo\?q=blind%20box$/);
  });
});

test.describe("Buscador del header (móvil)", () => {
  // Viewport de teléfono: el campo en línea se oculta y aparece la lupa.
  test.use({ viewport: { width: 390, height: 740 } });

  test("la lupa abre el panel y el campo de búsqueda recibe el foco", async ({
    page,
  }) => {
    await page.goto("/");

    // La lupa es el único botón del header con aria-expanded (selector estable
    // aunque haya otros botones "Buscar" ocultos en el DOM).
    const lupa = page.getByRole("banner").locator("button[aria-expanded]");
    await expect(lupa).toBeVisible();
    await expect(lupa).toHaveAttribute("aria-expanded", "false");

    await lupa.click();

    await expect(lupa).toHaveAttribute("aria-expanded", "true");
    // Solo el campo del panel móvil es visible (el de escritorio queda oculto
    // por CSS); recibe el foco al abrir para poder escribir de inmediato.
    const campo = page
      .getByRole("textbox", { name: "Buscar productos" })
      .filter({ visible: true });
    await expect(campo).toBeVisible();
    await expect(campo).toBeFocused();
  });

  test("buscar desde el panel móvil navega a /catalogo?q=…", async ({
    page,
  }) => {
    await page.goto("/");

    await page.getByRole("banner").locator("button[aria-expanded]").click();

    const campo = page
      .getByRole("textbox", { name: "Buscar productos" })
      .filter({ visible: true });
    await campo.fill("peluche");
    await campo.press("Enter");

    await expect(page).toHaveURL(/\/catalogo\?q=peluche$/);
  });
});

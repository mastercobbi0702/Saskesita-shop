import { test, expect } from "./fixtures";

/**
 * Banner de consentimiento de cookies: aparece sin consentimiento, se acepta y
 * no vuelve a aparecer (consentimiento guardado en localStorage).
 */
test.describe("Banner de cookies", () => {
  test("aparece sin consentimiento, se acepta y no reaparece", async ({
    page,
  }) => {
    await page.goto("/");
    const banner = page.getByRole("region", { name: "Aviso de cookies" });
    await expect(banner).toBeVisible();
    await expect(
      banner.getByRole("link", { name: "Aviso de privacidad" }),
    ).toHaveAttribute("href", "/legal/aviso-privacidad");

    await banner.getByRole("button", { name: "Aceptar" }).click();
    await expect(banner).toBeHidden();

    await page.reload();
    await expect(
      page.getByRole("region", { name: "Aviso de cookies" }),
    ).toHaveCount(0);
  });

  test("no bloquea la interacción con la página (pointer-events)", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(
      page.getByRole("region", { name: "Aviso de cookies" }),
    ).toBeVisible();
    // El CTA del hero sigue siendo clickeable pese al banner visible.
    await page.getByRole("link", { name: "Ver catálogo" }).first().click();
    await expect(page).toHaveURL(/\/catalogo/);
  });
});

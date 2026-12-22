/**
 * Sección 3 §3, pieza 6 · marquesina de avisos: se mueve, el lector la lee una
 * sola vez (la copia lleva aria-hidden), pausa con su botón (WCAG 2.2.2) y con
 * reducir movimiento queda fija con todos los avisos visibles.
 */
import { test, expect } from "./fixtures";

const estadoCinta = (page: import("@playwright/test").Page) =>
  page
    .locator(".sk-marquesina__cinta")
    .evaluate((el) => el.getAnimations()[0]?.playState ?? "sin animación");

test.describe("Marquesina de avisos", () => {
  test("se mueve, se lee una vez y pausa con su botón", async ({ page }) => {
    await page.goto("/");
    const marquesina = page.getByRole("region", { name: "Avisos de la tienda" });
    await expect(marquesina.getByRole("listitem")).toHaveCount(2);
    await expect(marquesina.getByRole("listitem").first()).toContainText(
      "Envío gratis en compras desde $5,000.00",
    );
    // B7-bis T2 (CI nocturno 50709318254): el ratón virtual empieza en (0, 0), encima de la
    // marquesina, y el `:hover` la pausa (Chromium sin pantalla en Linux): se aleja antes de medir.
    await page.mouse.move(5, 700);
    await expect.poll(() => estadoCinta(page)).toBe("running");

    await marquesina.getByText("Pausar avisos").click();
    await expect(marquesina.getByRole("switch", { name: "Pausar avisos" })).toBeChecked();
    await page.mouse.move(5, 700); // fuera de la marquesina: que no pause el hover
    expect(await estadoCinta(page)).toBe("paused");
  });

  test.describe("con reducir movimiento", () => {
    test.use({ reducedMotion: "reduce" });

    test("los avisos quedan fijos, visibles y sin botón de pausa", async ({ page }) => {
      await page.goto("/");
      const marquesina = page.getByRole("region", { name: "Avisos de la tienda" });
      for (const aviso of await marquesina.getByRole("listitem").all())
        await expect(aviso).toBeVisible();
      await expect(marquesina.getByRole("switch")).toHaveCount(0);
      expect(await estadoCinta(page)).toBe("sin animación");
    });
  });
});

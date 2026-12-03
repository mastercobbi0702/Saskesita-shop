import type { Locator } from "@playwright/test";
import { test, expect } from "./fixtures";

/**
 * Navegación pendiente (Sección 6 §3.8, E7): donde no hay precarga (tarjetas
 * en el celular, «Ir a pagar»), un punto confirma el toque mientras llega la
 * página. Se retrasa a propósito la respuesta RSC de la ficha para ver ese
 * estado intermedio.
 */
const SLUG = "figura-nendoroid-sakura";
const TARJETA = /^Ver (producto|preventa): Figura Nendoroid Sakura$/;

/**
 * Ancho de la caja de margen del punto (margen izquierdo + ancho + margen
 * derecho). Debe ser 0: así el punto no suma al ancho del subrayado de la
 * tarjeta ni corre el texto centrado de «Ir a pagar →».
 */
async function anchoDeMargen(punto: Locator): Promise<number> {
  return punto.evaluate((el) => {
    const estilo = getComputedStyle(el);
    return (
      parseFloat(estilo.marginLeft) +
      el.getBoundingClientRect().width +
      parseFloat(estilo.marginRight)
    );
  });
}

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

test.describe("Navegación pendiente en el celular", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });

  test("la tarjeta muestra el punto mientras llega la ficha", async ({
    page,
  }) => {
    await page.goto("/catalogo?q=Sakura");
    await page.route(
      (url) =>
        url.pathname === `/producto/${SLUG}` && url.searchParams.has("_rsc"),
      async (ruta) => {
        await new Promise((listo) => setTimeout(listo, 1_500));
        await ruta.continue();
      },
    );
    const tarjeta = page.getByRole("link", { name: TARJETA });
    const punto = tarjeta.locator("[data-indicador-pendiente]");
    await expect(punto).toHaveCount(1);
    await expect(tarjeta.locator("[data-pendiente]")).toHaveCount(0);

    // El punto no alarga el subrayado del CTA: queda fuera de su caja (a la
    // derecha) y su caja de margen mide 0 px.
    expect(await anchoDeMargen(punto)).toBeCloseTo(0, 1);
    const cajaPunto = await punto.boundingBox();
    const cajaCta = await punto.locator("xpath=..").boundingBox();
    expect(cajaPunto!.x).toBeGreaterThanOrEqual(
      cajaCta!.x + cajaCta!.width - 0.5,
    );

    await tarjeta.tap();

    await expect(tarjeta.locator("[data-pendiente]")).toHaveCount(1);
    await page.waitForURL(`**/producto/${SLUG}`);
  });
});

test.describe("Navegación pendiente en el carrito", () => {
  test("«Ir a pagar» lleva el punto", async ({ page }) => {
    await page.goto(`/producto/${SLUG}`);
    await page.getByRole("button", { name: "Agregar al carrito" }).click();
    await expect(page.getByText("¡Agregado al carrito!")).toBeVisible();
    await page.goto("/carrito");
    const punto = page
      .getByRole("link", { name: /Ir a pagar/ })
      .locator("[data-indicador-pendiente]");
    await expect(punto).toHaveCount(1);
    // No corre el texto centrado del botón.
    expect(await anchoDeMargen(punto)).toBeCloseTo(0, 1);
  });
});

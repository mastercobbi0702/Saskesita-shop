import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

/**
 * Medición con visitas reales (decisión S6-7; Sección 6, A.5): Speed Insights
 * carga solo con el consentimiento de cookies analíticas, como Vercel
 * Analytics. En local los scripts responden 404 (solo existen en Vercel); aquí
 * basta con ver si se piden o no.
 */
const SCRIPT = "/_vercel/speed-insights/script.js";
const SCRIPT_ANALITICA = "/_vercel/insights/script.js";

/** Pedidos de cualquiera de los dos scripts: viajan en el mismo fragmento. */
function pedidosDelScript(page: Page): string[] {
  const vistos: string[] = [];
  page.on("request", (peticion) => {
    const ruta = new URL(peticion.url()).pathname;
    if (ruta === SCRIPT || ruta === SCRIPT_ANALITICA) vistos.push(peticion.url());
  });
  return vistos;
}

test.describe("Medición con visitas reales", () => {
  test("sin decidir sobre las cookies no se carga", async ({ page }) => {
    const vistos = pedidosDelScript(page);
    await page.goto("/");
    await page.waitForTimeout(1_500);
    expect(vistos).toEqual([]);
  });

  test("con «Solo esenciales» no se carga", async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem("saskesita_cookies_v1", "esenciales");
      } catch {
        /* sin almacenamiento: no hay consentimiento */
      }
    });
    const vistos = pedidosDelScript(page);
    await page.goto("/");
    await page.waitForTimeout(1_500);
    expect(vistos).toEqual([]);
  });

  test("al aceptar las cookies se carga sin recargar la página", async ({
    page,
  }) => {
    await page.goto("/");
    const banner = page.getByRole("region", { name: "Aviso de cookies" });
    await expect(banner).toBeVisible();
    const pedido = page.waitForRequest(
      (peticion) => new URL(peticion.url()).pathname === SCRIPT,
    );
    // Vercel Analytics comparte el fragmento diferido: también se pide al aceptar.
    const pedidoAnalitica = page.waitForRequest(
      (peticion) => new URL(peticion.url()).pathname === SCRIPT_ANALITICA,
    );
    await banner.getByRole("button", { name: "Aceptar" }).click();
    await Promise.all([pedido, pedidoAnalitica]);
  });

  test("si el fragmento no llega, aceptar las cookies no rompe la página", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const banner = page.getByRole("region", { name: "Aviso de cookies" });
    await expect(banner).toBeVisible();
    // Pestaña vieja tras un despliegue (o mala red): los fragmentos ya no están.
    await page.route("**/_next/static/chunks/**", (ruta) => ruta.abort());
    const fallo = page.waitForEvent("requestfailed", (peticion) =>
      peticion.url().includes("/_next/static/chunks/"),
    );
    await banner.getByRole("button", { name: "Aceptar" }).click();
    await fallo;
    await page.waitForTimeout(1_500);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Catálogo");
  });
});

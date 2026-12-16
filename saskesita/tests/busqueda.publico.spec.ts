import { test, expect, type Page } from "@playwright/test";
import { test as testTienda } from "./fixtures";

/**
 * Búsqueda en el catálogo (Sección 6 §4.1) sobre el seed. Solo verifica
 * pertenencia, nunca posición: los specs `dinero` siembran productos en
 * paralelo (§4.3, regla 3). El envío sin JS a /catalogo?q=blind+box ya lo
 * cubre encabezado-persistente.publico.spec.ts.
 */
void test;
const enMain = (page: Page, slug: string) =>
  page.locator(`main a[href="/producto/${slug}"]`).first();

testTienda.describe("Búsqueda en el catálogo (seed)", () => {
  for (const [q, slug] of [
    ["acrilico", "llavero-acrilico-chibi"],
    ["edicion", "figura-premium-edicion-limitada"],
    ["sakura nendoroid", "figura-nendoroid-sakura"],
    ["pikachu 30 cm", "peluche-pikachu-30cm"],
    ["1/7", "figura-scale-rem"],
    ["vol 1", "manga-vol-1-esp"],
  ] as const) {
    testTienda(`«${q}» encuentra ${slug}`, async ({ page }) => {
      await page.goto(`/catalogo?q=${encodeURIComponent(q)}`);
      await expect(enMain(page, slug)).toBeVisible();
    });
  }

  testTienda("«totorro» encuentra Totoro y avisa que es lo más parecido", async ({ page }) => {
    await page.goto("/catalogo?q=totorro");
    await expect(enMain(page, "peluche-totoro-mediano")).toBeVisible();
    await expect(
      page.getByText("No encontramos «totorro» tal cual; te mostramos lo más parecido."),
    ).toBeVisible();
  });

  testTienda("«zzzzqx»: mascota, sugerencias y ninguna tarjeta", async ({ page }) => {
    await page.goto("/catalogo?q=zzzzqx");
    await expect(page.getByText("No encontramos productos para «zzzzqx».")).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Sugerencias" }).getByRole("link").first(),
    ).toBeVisible();
    await expect(page.locator('main a[href^="/producto/"]')).toHaveCount(0);
    // «saskesita-10» calza el PNG de /stickers (sin la fase 4) y el AVIF de /adornos (con ella,
    // montado después de `load`: toHaveCount reintenta hasta que aparece).
    await expect(page.locator('main img[src*="saskesita-10"]')).toHaveCount(1);
    await expect(page.locator("main p[role=status]")).toHaveText("0 productos");
  });

  testTienda("con q dentro de una pestaña sin resultados ofrece buscar en todo el catálogo", async ({ page }) => {
    await page.goto("/catalogo?q=sakura&preventa=1");
    const enlace = page.getByRole("link", { name: /Buscar «sakura» en todo el catálogo \(\d+\)/ });
    await expect(enlace).toBeVisible();
    await expect(enlace).toHaveAttribute("href", "/catalogo?q=sakura");
  });

  testTienda("sin q y sin resultados: «Se asoma» y el texto de siempre", async ({ page }) => {
    await page.goto("/catalogo?categoria=no-existe-xyz");
    await expect(page.getByText("No hay productos que coincidan con estos filtros.")).toBeVisible();
    await expect(page.locator('main img[src*="saskesita-03"]')).toHaveCount(1);
  });
});

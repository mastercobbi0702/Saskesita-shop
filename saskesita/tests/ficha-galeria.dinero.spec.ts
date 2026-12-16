/**
 * Sección 3 §8 · galería de la ficha: deslizar con puntos (celular) y
 * miniaturas (escritorio) sin JS, zoom que se descarga solo al tocar la foto
 * (diálogo con lupa que se cierra con Esc) y, si está agotado, la foto en gris
 * con la banda decorativa. La primera foto sigue siendo el LCP.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

const FOTOS = ["/stickers/saskesita-01.png", "/stickers/saskesita-02.png", "/stickers/saskesita-03.png"];

async function fichaConFotos(fotos: string[], stock = 4): Promise<{ slug: string; nombre: string }> {
  const v = await crearVariante({ precio: 520, stock });
  const { data, error } = await admin()
    .from("productos")
    .update({ imagenes: fotos })
    .eq("id", v.productoId)
    .select("slug, nombre")
    .single();
  if (error) throw new Error(error.message);
  return data as { slug: string; nombre: string };
}

test.describe("E2E · galería de la ficha (Sección 3 §8)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("escritorio: miniaturas, primera foto eager y el zoom llega al tocar", async ({ page }) => {
    const { slug, nombre } = await fichaConFotos(FOTOS);
    await page.goto(`/producto/${slug}`);
    await page.waitForLoadState("networkidle");
    const scripts: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() === "script") scripts.push(r.url());
    });

    const galeria = page.getByRole("group", { name: `Fotos de ${nombre}` });
    await expect(galeria.locator("img").first()).toHaveAttribute("fetchpriority", "high");
    await expect(page.getByRole("navigation", { name: "Miniaturas" }).getByRole("link")).toHaveCount(3);
    await expect(page.locator("[data-zoom-foto]")).toHaveCount(0);

    await galeria.getByRole("button", { name: "Ampliar foto 1" }).click();
    const zoom = page.getByRole("dialog", { name: `${nombre} · foto 1` });
    await expect(zoom).toBeVisible();
    expect(scripts.length, "el fragmento del zoom se descarga al tocar, no antes").toBeGreaterThan(0);

    // Lupa: con el cursor encima, la foto se amplía ×2.5.
    await zoom.locator("img").hover();
    await expect(zoom.locator("img")).toHaveCSS("transform", /^matrix\(2\.5, 0, 0, 2\.5/);
    const axe = await new AxeBuilder({ page })
      .include("dialog")
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(page.locator("[data-zoom-foto]")).toHaveCount(0);
    await expect(galeria.getByRole("button", { name: "Ampliar foto 1" })).toBeFocused();
  });

  test.describe("celular", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("un punto por foto, sin miniaturas, y el punto lleva a su foto", async ({ page }) => {
      const { slug } = await fichaConFotos(FOTOS);
      await page.goto(`/producto/${slug}`);
      const puntos = page.getByRole("navigation", { name: "Elegir foto" }).getByRole("link");
      await expect(puntos).toHaveCount(3);
      await expect(page.getByRole("navigation", { name: "Miniaturas" })).toBeHidden();
      await puntos.nth(2).click();
      await expect(page).toHaveURL(/#foto-3$/);
      await expect(page.locator("#foto-3")).toBeInViewport();
    });

    test("los puntos contrastan 3:1 con el fondo de página (WCAG 1.4.11)", async ({ page }) => {
      const { slug } = await fichaConFotos(FOTOS);
      await page.goto(`/producto/${slug}`);
      const ratio = await page.evaluate(() => {
        const rgb = (c: string) => (c.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map(Number);
        const lum = ([r, g, b]: number[]) => {
          const [R, G, B] = [r, g, b].map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
          return 0.2126 * R + 0.7152 * G + 0.0722 * B;
        };
        const punto = document.querySelector('nav[aria-label="Elegir foto"] a > span')!;
        const a = lum(rgb(getComputedStyle(punto).backgroundColor));
        const b = lum(rgb(getComputedStyle(document.body).backgroundColor));
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      expect(ratio).toBeGreaterThanOrEqual(3);
    });
  });

  test("agotado: la foto va en gris con la banda decorativa", async ({ page }) => {
    const { slug } = await fichaConFotos(FOTOS.slice(0, 1), 0);
    await page.goto(`/producto/${slug}`);
    const banda = page.locator(".sk-agotado .sk-banda");
    await expect(banda).toHaveText("Agotado");
    await expect(banda).toHaveAttribute("aria-hidden", "true");
    // Con una sola foto no hay puntos ni miniaturas.
    await expect(page.getByRole("navigation", { name: "Miniaturas" })).toHaveCount(0);
  });
});

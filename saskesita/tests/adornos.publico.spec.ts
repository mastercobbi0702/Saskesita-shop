/**
 * Sección 6 §3.11 (E9) contra el build de producción:
 * - los adornos se sirven con caché inmutable de un año;
 * - ninguna respuesta es image/gif;
 * - 0 KB de adornos antes del LCP, ≤ 60 KB sobre el pliegue y ≤ 150 KB por página.
 */
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { adornosQueCompiten, type MedidaAdornos } from "./helpers/adornos";

const RUTAS = [
  "/",
  "/catalogo",
  "/producto/figura-nendoroid-sakura",
  "/carrito",
  "/favoritos",
  "/ayuda",
  "/catalogo?q=zzzzqx-sin-resultados",
  "/producto/no-existe-qa-adornos",
];

/**
 * `load`, el último candidato a LCP (hora, URL si es imagen y cuándo bajó) y cada recurso de
 * /adornos/ con su inicio y sus bytes.
 */
async function medir(page: Page): Promise<MedidaAdornos> {
  return page.evaluate(async () => {
    const ultimo = await new Promise<{ lcp: number; lcpUrl: string; lcpCarga: number }>((listo) => {
      new PerformanceObserver((lista) => {
        const e = lista.getEntries().at(-1) as (PerformanceEntry & { url?: string; loadTime?: number }) | undefined;
        listo({ lcp: e?.startTime ?? 0, lcpUrl: e?.url ?? "", lcpCarga: e?.loadTime ?? 0 });
      }).observe({ type: "largest-contentful-paint", buffered: true });
      window.setTimeout(() => listo({ lcp: 0, lcpUrl: "", lcpCarga: 0 }), 3000);
    });
    const navegacion = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
    const adornos = (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((r) => new URL(r.name).pathname.startsWith("/adornos/"))
      .map((r) => ({ url: r.name, inicio: r.startTime, bytes: r.encodedBodySize }));
    return { ...ultimo, load: navegacion.loadEventStart, adornos };
  });
}

const kb = (xs: { bytes: number }[]) => xs.reduce((s, a) => s + a.bytes, 0) / 1024;

test.describe("E9 · adornos", () => {
  test("los adornos llevan caché inmutable de un año", async ({ request }) => {
    const r = await request.get("/adornos/mascota/saskesita-09.v1.avif");
    expect(r.status()).toBe(200);
    expect(r.headers()["cache-control"]).toBe("public, max-age=31536000, immutable");
  });

  for (const ruta of RUTAS) {
    test(`${ruta}: sin GIF; 0 KB antes del LCP, ≤ 60 KB sobre el pliegue y ≤ 150 KB en total`, async ({ page }) => {
      const gifs: string[] = [];
      page.on("response", (r) => {
        if ((r.headers()["content-type"] ?? "").startsWith("image/gif")) gifs.push(r.url());
      });
      await page.goto(ruta, { waitUntil: "load" });
      await page.waitForTimeout(1000); // las mascotas llegan después de `load`
      const arriba = await medir(page);
      expect(arriba.lcp, "LCP medido").toBeGreaterThan(0);
      expect(arriba.load, "load medido").toBeGreaterThan(0);
      // Antes del LCP = le compite la red: pedido antes de `load` o, si el LCP es una foto, antes de
      // que bajara. En un estado vacío la mascota puede ser el LCP (tests/helpers/adornos.ts).
      expect(adornosQueCompiten(arriba), "adornos pedidos antes del LCP").toEqual([]);
      expect(kb(arriba.adornos), "adornos sobre el pliegue (KB)").toBeLessThanOrEqual(60);

      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(1000);
      expect(kb((await medir(page)).adornos), "adornos en toda la página (KB)").toBeLessThanOrEqual(150);
      expect(gifs).toEqual([]);
    });
  }
});

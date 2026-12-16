/**
 * Sección 3 §3 y §9 · el movimiento respeta a quien lo pide quieto y se
 * detiene solo (decisión 14, WCAG 2.2.2):
 * - con «reducir movimiento» no corre ninguna animación y los avisos de la
 *   marquesina se leen completos;
 * - sin esa preferencia, a los 5.5 s solo siguen las animaciones de tiempo
 *   sin fin (marquesina y brillo de carga). La aparición al desplazar depende
 *   del desplazamiento y no cuenta (S14).
 */
import { test, expect } from "./fixtures";

const RUTAS = ["/", "/catalogo", "/producto/figura-nendoroid-sakura", "/carrito", "/favoritos", "/ayuda"];
const SIN_FIN = ["sk-marquesina", "sk-brillo"];

test.describe("Movimiento · con reducir movimiento", () => {
  test.use({ reducedMotion: "reduce" });

  for (const ruta of RUTAS) {
    test(`${ruta}: ninguna animación y la marquesina completa`, async ({ page }) => {
      await page.goto(ruta, { waitUntil: "load" });
      await page.waitForTimeout(1500);
      expect(await page.evaluate(() => document.getAnimations().map((a) => (a as CSSAnimation).animationName ?? "transición"))).toEqual([]);
      const ancho = page.viewportSize()!.width;
      for (const aviso of await page.getByRole("region", { name: "Avisos de la tienda" }).getByRole("listitem").all()) {
        const caja = (await aviso.boundingBox())!;
        expect(caja.x).toBeGreaterThanOrEqual(0);
        expect(caja.x + caja.width).toBeLessThanOrEqual(ancho);
      }
    });
  }
});

test.describe("Movimiento · se detiene solo en 5 s", () => {
  for (const ruta of RUTAS) {
    test(`${ruta}: a los 5.5 s solo siguen las piezas sin fin`, async ({ page }) => {
      await page.goto(ruta, { waitUntil: "load" });
      await page.waitForTimeout(5500);
      const enCurso = await page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.timeline === document.timeline && a.playState === "running")
          .map((a) => (a as CSSAnimation).animationName ?? "transición"),
      );
      expect(enCurso.filter((n) => !SIN_FIN.includes(n))).toEqual([]);
    });
  }
});

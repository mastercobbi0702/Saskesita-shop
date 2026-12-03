/**
 * Sección 3 §5 · la mascota acompaña cada momento con su pose: siempre
 * decorativa (alt vacío y aria-hidden), con el mensaje en texto, en AVIF de
 * /adornos y nunca con la rotación de /stickers.
 */
import { test, expect } from "./fixtures";

const pose = (n: string) => `/adornos/mascota/saskesita-${n}.v1.avif`;

const MOMENTOS = [
  ["/favoritos", "03", "Aún no tienes favoritos"],
  ["/carrito", "03", "Tu carrito espera algo bonito"],
  ["/checkout", "03", "Tu carrito espera algo bonito"],
  ["/catalogo?q=zzzzqx-sin-resultados", "10", "¿Probamos otra palabra?"],
  ["/ayuda", "07", "¿Dudas? Escríbenos por WhatsApp"],
  ["/pedido/recuperar", "07", "Recupera tu pedido"],
  ["/producto/no-existe-qa-mascota", "02", "No encontramos esta página"],
] as const;

test.describe("La mascota en cada momento (Sección 3 §5)", () => {
  for (const [ruta, n, texto] of MOMENTOS) {
    test(`${ruta}: pose ${n}, decorativa y con el mensaje en texto`, async ({ page }) => {
      await page.goto(ruta);
      await expect(page.getByText(texto).first()).toBeVisible();
      const mascota = page.locator(`img[src="${pose(n)}"]`);
      await expect(mascota).toBeVisible();
      await expect(mascota).toHaveAttribute("alt", "");
      await expect(mascota).toHaveAttribute("aria-hidden", "true");
      // Cabe en la caja que se le reserva: las poses no son cuadradas y el preflight pone `height: auto`.
      const [alto, ancho, cajaAlto, cajaAncho] = await mascota.evaluate((img: HTMLElement) => [
        img.offsetHeight,
        img.offsetWidth,
        img.parentElement!.offsetHeight,
        img.parentElement!.offsetWidth,
      ]);
      expect(alto).toBeLessThanOrEqual(cajaAlto);
      expect(ancho).toBeLessThanOrEqual(cajaAncho);
      await expect(page.locator('img[src^="/stickers/"]')).toHaveCount(0);
    });
  }
});

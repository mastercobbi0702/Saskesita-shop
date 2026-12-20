/**
 * Sección 3 §3 y §6 · el héroe: foto destacada como LCP (eager + prioridad
 * alta), fondo que respira, CTA que late y la mascota que saluda, que llega
 * después de cargar la página. Cambia el destacado global: lo regresa al final.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { tomarCandado } from "./helpers/candado";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe("E2E · héroe de la portada", () => {
  // Las dos pruebas cambian el destacado global: una después de la otra.
  test.describe.configure({ mode: "serial" });
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  let previo: string | null = null;
  let soltar: (() => Promise<void>) | undefined;
  test.beforeAll(async () => {
    // B7: portada-panel.dinero.spec.ts también cambia el destacado y corre en otro worker: se
    // espera a que lo devuelva (tests/helpers/candado.ts). Su prueba tarda hasta 2 minutos.
    test.setTimeout(300_000);
    soltar = await tomarCandado("destacado_portada");
    previo = (await consultaPg<{ id: string }>("select id from public.productos where destacado_portada"))[0]?.id ?? null;
  });
  test.afterAll(async () => {
    try {
      await consultaPg("update public.productos set destacado_portada = false where destacado_portada");
      if (previo) await consultaPg("update public.productos set destacado_portada = true where id = $1", [previo]);
      await limpiarTodo();
    } finally {
      await soltar?.();
    }
  });

  test("foto destacada eager, fondo que respira, CTA que late y mascota", async ({ page }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 650, stock: 4 });
    await consultaPg("update public.productos set imagenes = $2 where id = $1", [v.productoId, ["/stickers/saskesita-06.png"]]);
    await consultaPg("update public.productos set destacado_portada = false where destacado_portada");
    await consultaPg("update public.productos set destacado_portada = true where id = $1", [v.productoId]);

    const heroe = page.locator("section", { has: page.getByRole("heading", { level: 1 }) });
    const foto = heroe.locator('img[fetchpriority="high"]');
    // El destacado se cachea 60 s: se recarga hasta que la portada lo ve. La
    // portada que sirve el build puede no traer foto (la base de prueba no las
    // tiene): sin el tope, getAttribute esperaría la foto sin recargar nunca.
    await expect
      .poll(
        async () => {
          await page.goto("/");
          return (await foto.getAttribute("src", { timeout: 1_000 }).catch(() => null)) ?? "";
        },
        { timeout: 90_000, intervals: [5_000] },
      )
      .toMatch(/saskesita-06\.png/);
    await expect(foto).toHaveAttribute("loading", "eager");
    await expect(heroe.locator(".sk-respira")).toHaveCount(1);
    await expect(heroe.getByRole("link", { name: "Ver catálogo" })).toHaveClass(/sk-late/);
    const mascota = heroe.locator('img[src="/adornos/mascota/saskesita-09.v1.avif"]');
    await expect(mascota).toBeVisible();
    await expect(mascota).toHaveClass(/sk-balanceo/);
    await expect(heroe.locator(".sk-chispa")).toHaveCount(5);
  });

  /**
   * B2 T15 (inv:catalogo, riesgo 8; M6): el héroe solo muestra algo que se puede
   * comprar. El destacado se elige desde el panel: `destacarProductoAction`
   * invalida `productos`, así que la primera visita ya lee el destacado nuevo y
   * el «no sale» no es caché vieja. La pieza se repone por pg, que no invalida:
   * se recarga hasta que la lectura de 60 s la ve.
   */
  test.describe("destacado agotado (B2 T15)", () => {
    test.use({ storageState: ESTADO_SESION });
    test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

    test("agotado no sale en el héroe; con una pieza, sí", async ({ page }) => {
      test.setTimeout(150_000);
      const nombre = `${MARCA} Héroe agotado`;
      const v = await crearVariante({ precio: 640, stock: 0, nombre });
      await consultaPg("update public.productos set imagenes = $2 where id = $1", [
        v.productoId,
        ["/stickers/saskesita-05.png"],
      ]);

      await page.goto("/panel/portada");
      const destacado = page.getByRole("region", { name: "Colección destacada del héroe" });
      await destacado.getByLabel("Producto destacado").selectOption(v.productoId);
      await Promise.all([
        page.waitForEvent("load"),
        destacado.getByRole("button", { name: "Guardar destacado" }).click(),
      ]);
      const elegido = await consultaPg<{ id: string }>("select id from public.productos where destacado_portada");
      expect(elegido.map((x) => x.id)).toEqual([v.productoId]);

      const heroe = page.locator("section", { has: page.getByRole("heading", { level: 1 }) });
      const suyo = heroe.getByRole("link", { name: `Ver ${nombre}` });
      await page.goto("/");
      await expect(heroe.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(suyo).toHaveCount(0);

      await consultaPg("update public.inventario set stock_actual = 1 where variante_id = $1", [v.varianteId]);
      await expect
        .poll(
          async () => {
            await page.goto("/");
            return suyo.count();
          },
          { timeout: 100_000, intervals: [5_000] },
        )
        .toBe(1);
      await expect(suyo.locator('img[fetchpriority="high"]')).toHaveAttribute("src", /saskesita-05\.png/);
    });
  });
});

/**
 * Sección 3 §3 y §6 · el héroe: foto destacada como LCP (eager + prioridad
 * alta), fondo que respira, CTA que late y la mascota que saluda, que llega
 * después de cargar la página. Cambia el destacado global: lo regresa al final.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { credencialesPresentes } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe("E2E · héroe de la portada", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  let previo: string | null = null;
  test.beforeAll(async () => {
    previo = (await consultaPg<{ id: string }>("select id from public.productos where destacado_portada"))[0]?.id ?? null;
  });
  test.afterAll(async () => {
    await consultaPg("update public.productos set destacado_portada = false where destacado_portada");
    if (previo) await consultaPg("update public.productos set destacado_portada = true where id = $1", [previo]);
    await limpiarTodo();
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
});

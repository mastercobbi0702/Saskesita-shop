import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

/**
 * Rendimiento con foto real en el HTML (Sección 6 · E4/E6). Los productos del
 * seed no tienen foto, así que se siembra uno. La URL usa el patrón permitido
 * en next.config (remotePatterns); la foto no necesita existir: se mira el
 * HTML, el srcset y el ancho que elige el navegador.
 */
const FOTO =
  "https://hnhregqfoosabkworvgt.supabase.co/storage/v1/object/public/productos/qa-rendimiento.jpg";

test.describe("Rendimiento · ficha y tarjetas con foto (siembra)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let slug = "";
  test.beforeAll(async () => {
    const { productoId } = await crearVariante({ precio: 450, stock: 5 });
    const { data, error } = await admin()
      .from("productos")
      .update({ imagenes: [FOTO] })
      .eq("id", productoId)
      .select("slug")
      .single();
    if (error || !data) throw new Error(`siembra con foto: ${error?.message}`);
    slug = (data as { slug: string }).slug;
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("la foto principal de la ficha es un <img> con fetchPriority=high antes del byte 40 000", async ({
    request,
  }) => {
    const respuesta = await request.get(`/producto/${slug}`);
    expect(respuesta.status()).toBe(200);
    // latin1: un carácter por byte, así el índice es la posición en bytes.
    const html = (await respuesta.body()).toString("latin1");
    // React escribe el atributo como `fetchPriority` (no lo pasa a minúsculas),
    // y además precarga la foto con un <link> en el <head>: se busca el <img>.
    const foto = /<img\b[^>]*fetchpriority="high"[^>]*>/i.exec(html);
    expect(foto, "no hay <img> con fetchPriority=high").not.toBeNull();
    expect(foto![0]).toContain("qa-rendimiento.jpg");
    expect(foto!.index).toBeLessThan(40_000);
  });

  for (const [dpr, ancho] of [
    [2, "384"],
    [3, "480"],
  ] as const) {
    test.describe(`celular con DPR ${dpr}`, () => {
      test.use({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: dpr,
        isMobile: true,
      });

      test(`la primera tarjeta del catálogo pide ${ancho}w`, async ({ page }) => {
        await page.goto(`/catalogo?q=${MARCA}`);
        const foto = page
          .getByRole("main")
          .locator('img[src*="/_next/image"]')
          .first();
        await expect
          .poll(() =>
            foto.evaluate((img: HTMLImageElement) =>
              new URL(img.currentSrc, location.href).searchParams.get("w"),
            ),
          )
          .toBe(ancho);
      });
    });
  }
});

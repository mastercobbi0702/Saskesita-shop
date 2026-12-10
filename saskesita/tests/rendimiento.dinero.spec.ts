import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

/**
 * Rendimiento con foto real en el HTML (Sección 6 · E4/E6). Los productos del
 * seed no tienen foto, así que se siembra uno. La foto es un sticker de
 * `public/`: la sirve el mismo servidor local y /_next/image la optimiza sin
 * salir a internet. Antes apuntaba al Storage público de producción, y el
 * optimizador pedía allá una foto que no existe (400). Se mira el HTML, el
 * srcset y el ancho que elige el navegador.
 */
const FOTO = "/stickers/saskesita-04.png";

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
    expect(foto![0]).toContain("saskesita-04.png");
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
        await expect(foto).toBeVisible();
        // No se lee el currentSrc de la tarjeta: Chromium emulando un celular a
        // veces precarga antes el candidato de escritorio (268px → 640w/828w) y,
        // si esa respuesta ya está en caché cuando la <img> elige, se queda con
        // ella. Con la foto de producción eso no pasaba porque daba 400 y nunca
        // quedaba en caché. Para medir solo lo que deciden srcset + sizes con el
        // viewport real, se copian a una <img> nueva con URLs `about:blank#<ancho>`,
        // que nunca están en caché (data: no sirve: Chromium no lo elige bien).
        const elegido = await foto.evaluate(async (img: HTMLImageElement) => {
          const prueba = new Image();
          prueba.sizes = img.sizes;
          prueba.srcset = img.srcset
            .split(",")
            .map((candidato) => {
              const [url, descriptor] = candidato.trim().split(/\s+/);
              return `about:blank#${new URL(url, location.href).searchParams.get("w")} ${descriptor}`;
            })
            .join(", ");
          prueba.alt = "";
          prueba.style.position = "absolute";
          document.body.append(prueba);
          await new Promise((listo) => setTimeout(listo, 0));
          const w = new URL(prueba.currentSrc).hash.slice(1);
          prueba.remove();
          return w;
        });
        expect(elegido).toBe(ancho);
      });
    });
  }
});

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
 * optimizador pedía allá una foto que no existe (400). Se mira el HTML y,
 * en el celular, qué anchos de la foto descarga el navegador.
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
        // El screen también es el del celular. Sin esto se hereda el 1920x1080 de
        // «Desktop Chrome», y el escáner de precarga de Chromium resuelve
        // `width=device-width` con el screen (1920) y no con el viewport (390):
        // a veces pide antes el candidato de escritorio (268px → 640w con DPR 2,
        // 828w con DPR 3) y la <img> se queda con él. Medido en frío, con un
        // proceso nuevo por corrida: con screen 1100 el ancho extra pasa a 750w
        // (la rama 33vw), o sea que lo decide el screen; con screen 390 no salió
        // nunca. En un celular real screen y device-width miden lo mismo: es un
        // artefacto de la emulación, no de la tienda web.
        screen: { width: 390, height: 844 },
        deviceScaleFactor: dpr,
        isMobile: true,
      });

      test(`la primera tarjeta del catálogo descarga solo ${ancho}w`, async ({ page }) => {
        // Se cuenta lo que el navegador descarga de verdad: una segunda descarga
        // de la foto (p. ej. una precarga con otro ancho) también hace fallar.
        const pedidas: string[] = [];
        page.on("request", (pedido) => {
          const url = new URL(pedido.url());
          if (url.pathname === "/_next/image" && url.searchParams.get("url") === FOTO) {
            pedidas.push(url.searchParams.get("w") ?? "?");
          }
        });
        await page.goto(`/catalogo?q=${MARCA}`);
        const foto = page
          .getByRole("main")
          .locator('img[src*="/_next/image"]')
          .first();
        await expect(foto).toBeVisible();
        await expect
          .poll(() =>
            foto.evaluate((img: HTMLImageElement) =>
              img.complete ? new URL(img.currentSrc, location.href).searchParams.get("w") : null,
            ),
          )
          .toBe(ancho);
        expect(pedidas).toEqual([ancho]);
      });
    });
  }
});

import { test, expect } from "./fixtures";

/**
 * Rendimiento · estructura, no tiempos (Sección 6 §4.1). Comprueba lo que la
 * velocidad no debe romper: la CSP sigue en las páginas HTML y los archivos
 * que sirve el CDN ya no pasan por el proxy (no traen x-request-id).
 */
test.describe("Rendimiento · estructura", () => {
  test("las páginas HTML llevan CSP con nonce", async ({ request }) => {
    for (const ruta of ["/", "/catalogo", "/ayuda"]) {
      const respuesta = await request.get(ruta);
      expect(respuesta.status(), ruta).toBe(200);
      expect(respuesta.headers()["content-security-policy"], ruta).toMatch(
        /script-src[^;]*'nonce-/,
      );
    }
  });

  test("robots, sitemap y manifest no pasan por el proxy", async ({
    request,
  }) => {
    for (const ruta of ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest"]) {
      const respuesta = await request.get(ruta);
      expect(respuesta.status(), ruta).toBe(200);
      expect(respuesta.headers()["x-request-id"], ruta).toBeUndefined();
    }
  });

  test("íconos: favicon.ico y apple-icon chico; el logo ya no es ícono ni se precarga con prioridad alta", async ({
    request,
  }) => {
    const html = await (await request.get("/ayuda")).text();
    const enlaces = html.match(/<link\b[^>]*>/g) ?? [];
    expect(
      enlaces.some(
        (l) => l.includes('rel="apple-touch-icon"') && l.includes("/apple-icon.png"),
      ),
    ).toBe(true);
    expect(
      enlaces.some((l) => /rel="(shortcut )?icon"/.test(l) && l.includes("logo.png")),
    ).toBe(false);
    // React 19 precarga por su cuenta las imágenes no diferidas del primer
    // envío, así que el logo conserva una precarga normal; lo que no debe
    // llevar es prioridad alta, para no competir con la foto del LCP.
    expect(
      enlaces.some(
        (l) =>
          l.includes('rel="preload"') &&
          l.includes("logo.png") &&
          /fetchpriority="high"/i.test(l),
      ),
    ).toBe(false);
    // Con `preload` Next no escribía `loading`; con `loading="eager"` sí.
    const logo = (html.match(/<img\b[^>]*>/g) ?? []).find((i) =>
      i.includes("logo.png"),
    );
    expect(logo, "<img> del logo").toContain('loading="eager"');
  });

  test("una ficha que no existe responde 404 real con noindex y conserva el encabezado", async ({
    page,
    request,
  }) => {
    const respuesta = await request.get("/producto/no-existe-qa-404");
    expect(respuesta.status()).toBe(404);
    expect(await respuesta.text()).toMatch(/<meta name="robots" content="noindex/);
    // Con notFound() antes de transmitir, Next manda un HTML mínimo y el
    // navegador pinta el 404 de (tienda), con encabezado, desde el payload RSC.
    const navegacion = await page.goto("/producto/no-existe-qa-404");
    expect(navegacion?.status()).toBe(404);
    await expect(page.getByRole("banner")).toBeVisible();
    await expect(
      page.getByRole("heading", { level: 1, name: "No encontramos esta página" }),
    ).toBeVisible();
  });

  test("una ruta que no existe responde 404 ligero con buscador GET", async ({
    request,
  }) => {
    const respuesta = await request.get("/ruta-que-no-existe-qa");
    expect(respuesta.status()).toBe(404);
    const html = await respuesta.text();
    expect(html).toContain('action="/catalogo"');
    expect(html).toContain('id="contenido"');
    expect(html).not.toContain("<header");
  });

  test("el <header> llega antes del byte 10 000", async ({ request }) => {
    for (const ruta of ["/", "/catalogo"]) {
      const cuerpo = await (await request.get(ruta)).body();
      const posicion = cuerpo.indexOf("<header");
      expect(posicion, ruta).toBeGreaterThan(-1);
      expect(posicion, ruta).toBeLessThan(10_000);
    }
  });
});

test.describe("Precarga en el celular", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("las tarjetas del catálogo no se precargan al aparecer en pantalla", async ({
    page,
  }) => {
    const precargas: string[] = [];
    page.on("request", (peticion) => {
      const url = new URL(peticion.url());
      const encabezados = peticion.headers();
      if (
        url.pathname.startsWith("/producto/") &&
        (encabezados["next-router-prefetch"] !== undefined ||
          url.searchParams.has("_rsc"))
      )
        precargas.push(url.pathname);
    });
    await page.goto("/catalogo");
    await page.mouse.wheel(0, 1500);
    await page.waitForTimeout(1500);
    expect(precargas).toEqual([]);
  });
});

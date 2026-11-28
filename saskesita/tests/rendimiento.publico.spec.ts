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
});

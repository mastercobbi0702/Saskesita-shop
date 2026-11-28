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
});

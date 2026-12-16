/**
 * Fase 3g · cabeceras de «Mi pedido» (spec §3.8): la regla de /pedido y /p va
 * DESPUÉS de la global, porque en next.config la última regla gana
 * (headers.md, «Header Overriding Behavior»).
 */
import { describe, expect, it } from "vitest";
import config from "../../next.config";

describe("next.config headers()", () => {
  it("las rutas privadas sobrescriben a la global con no-store, no-referrer y noindex", async () => {
    const reglas = await config.headers!();
    const fuentes = reglas.map((r) => r.source);
    expect(fuentes.indexOf("/:path*")).toBe(0);
    for (const fuente of ["/pedido/:path*", "/p/:path*"]) {
      const i = fuentes.indexOf(fuente);
      expect(i, fuente).toBeGreaterThan(0);
      const valores = Object.fromEntries(reglas[i].headers.map((h) => [h.key, h.value]));
      expect(valores).toEqual({
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
      });
    }
  });

  it("los adornos se sirven con caché inmutable de un año (Sección 6 E9)", async () => {
    const reglas = await config.headers!();
    const regla = reglas.find((r) => r.source === "/adornos/:path*");
    expect(regla?.headers).toEqual([
      { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ]);
  });
});

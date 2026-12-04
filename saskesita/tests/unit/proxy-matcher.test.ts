import { describe, expect, it, vi } from "vitest";

/**
 * Matcher del proxy (Sección 6 · E3). Es una lista NEGATIVA: toda ruta HTML,
 * incluida una nueva, sigue pasando por el proxy (CSP por nonce + sesión).
 * Salen robots, sitemap, manifest, opengraph-image, /api y los archivos
 * estáticos: los sirve el CDN sin esperar el arranque del proxy.
 */
vi.mock("@/lib/auth/middleware", () => ({ actualizarSesion: vi.fn() }));

import { config } from "@/proxy";

const fuente = config.matcher[0].source;
const regex = new RegExp(`^${fuente}$`);

const PASAN = [
  "/",
  "/catalogo",
  "/producto/figura-nendoroid-sakura",
  "/checkout",
  "/panel",
  "/panel/pedidos",
  "/cuenta/pedidos/1001",
  "/login",
  "/legal/terminos",
  "/ruta-que-no-existe",
  "/auth/callback",
];
const NO_PASAN = [
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
  "/opengraph-image",
  "/api/health",
  "/api/cron/stock-bajo",
  "/api/mercadopago/webhook",
  "/_next/static/chunks/a.js",
  "/_next/image",
  "/_vercel/insights/script.js",
  "/favicon.ico",
  "/logo.png",
  "/apple-icon.png",
  "/stickers/saludo.webp",
  "/adornos/nube.avif",
  "/adornos/brillo.webm",
  "/adornos/intro.mp4",
  "/fuentes/quicksand.woff2",
];

describe("Unit · matcher del proxy (E3)", () => {
  it.each(PASAN)("%s pasa por el proxy", (ruta) => {
    expect(regex.test(ruta)).toBe(true);
  });
  it.each(NO_PASAN)("%s no pasa por el proxy", (ruta) => {
    expect(regex.test(ruta)).toBe(false);
  });
  it("conserva el salto de los prefetch de next/link", () => {
    expect(config.matcher[0].missing).toEqual([
      { type: "header", key: "next-router-prefetch" },
      { type: "header", key: "purpose", value: "prefetch" },
    ]);
  });
});

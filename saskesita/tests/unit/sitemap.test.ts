import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * sitemap.xml (Sección 6 §2.5): sin querystrings; en tiempo de ejecución un
 * error de datos LANZA (el ISR de 60 s conserva el anterior) y solo durante
 * el build se atrapa, para no bloquear el despliegue.
 */
const estado = vi.hoisted(() => ({ fallar: false }));

vi.mock("@/lib/datos/catalogo", () => ({
  listarProductos: async () => {
    if (estado.fallar) throw new Error("buscar_catalogo: 57014 statement timeout");
    return [{ id: "p1", href: "/producto/figura-uno" }];
  },
}));

import sitemap from "@/app/sitemap";

describe("Unit · sitemap.xml", () => {
  afterEach(() => {
    estado.fallar = false;
    vi.unstubAllEnvs();
  });

  it("trae las rutas fijas y una por producto, sin querystrings", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/catalogo"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/producto/figura-uno"))).toBe(true);
    expect(urls.every((u) => !u.includes("?"))).toBe(true);
  });

  it("en tiempo de ejecución, un error de datos lanza", async () => {
    estado.fallar = true;
    await expect(sitemap()).rejects.toThrow("57014");
  });

  it("durante el build atrapa el error y deja solo las rutas fijas", async () => {
    estado.fallar = true;
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    const urls = (await sitemap()).map((e) => e.url);
    expect(urls.some((u) => u.endsWith("/catalogo"))).toBe(true);
    expect(urls.some((u) => u.includes("/producto/"))).toBe(false);
  });
});

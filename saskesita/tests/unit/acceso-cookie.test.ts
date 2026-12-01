/** Fase 3g · cookie del enlace privado (`sk_token`) y del enlace vencido. */
import { beforeEach, describe, expect, it, vi } from "vitest";

type Fijada = { nombre: string; valor: string; opciones: Record<string, unknown> };
const jar = vi.hoisted(() => ({ fijadas: [] as Fijada[], valores: new Map<string, string>() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (n: string) => (jar.valores.has(n) ? { name: n, value: jar.valores.get(n)! } : undefined),
    set: (nombre: string, valor: string, opciones: Record<string, unknown>) => {
      jar.fijadas.push({ nombre, valor, opciones });
    },
  }),
}));

import {
  fijarCookieAcceso, fijarTokenViejo, leerTokenPedido, leerTokenViejo,
  olvidarCookie, olvidarTokenViejo, rutaPedido,
} from "@/lib/acceso/cookie";

beforeEach(() => {
  jar.fijadas = [];
  jar.valores.clear();
});

describe("cookie de acceso (§3.8)", () => {
  it("fija sk_token en la ruta del pedido con la vida restante", async () => {
    const expira = new Date(Date.now() + 3600_000).toISOString();
    await fijarCookieAcceso("SK-01023", "skp_abc", expira);
    expect(jar.fijadas).toHaveLength(1);
    const f = jar.fijadas[0];
    expect(f.nombre).toBe("sk_token");
    expect(f.valor).toBe("skp_abc");
    expect(f.opciones).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/pedido/SK-01023" });
    expect(f.opciones.maxAge).toBeGreaterThan(3590);
    expect(f.opciones.maxAge).toBeLessThanOrEqual(3600);
  });

  it("no fija nada si el acceso ya venció", async () => {
    await fijarCookieAcceso("SK-01023", "skp_abc", new Date(Date.now() - 1000).toISOString());
    expect(jar.fijadas).toHaveLength(0);
  });

  it("codifica el número en la ruta", () => {
    expect(rutaPedido("SK 1/2")).toBe("/pedido/SK%201%2F2");
  });

  it("solo lee valores skp_ y olvida con maxAge 0 en la misma ruta", async () => {
    jar.valores.set("sk_token", "otra-cosa");
    expect(await leerTokenPedido("SK-01023")).toBeNull();
    jar.valores.set("sk_token", "skp_bien");
    expect(await leerTokenPedido("SK-01023")).toBe("skp_bien");
    await olvidarCookie("SK-01023");
    expect(jar.fijadas[0]).toMatchObject({
      nombre: "sk_token", valor: "", opciones: { path: "/pedido/SK-01023", maxAge: 0 },
    });
  });

  it("el token viejo vive 15 minutos solo en /pedido/recuperar", async () => {
    await fijarTokenViejo("skp_viejo");
    expect(jar.fijadas[0]).toMatchObject({
      nombre: "sk_token_viejo", valor: "skp_viejo",
      opciones: { httpOnly: true, path: "/pedido/recuperar", maxAge: 900 },
    });
    jar.valores.set("sk_token_viejo", "skp_viejo");
    expect(await leerTokenViejo()).toBe("skp_viejo");
    await olvidarTokenViejo();
    expect(jar.fijadas[1]).toMatchObject({ nombre: "sk_token_viejo", opciones: { maxAge: 0 } });
  });
});

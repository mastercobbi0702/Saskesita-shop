/**
 * 3k · `obtenerUsuarioAdmin` va envuelto en `cache` de React: el layout del panel,
 * `generateMetadata` y la página lo piden en el mismo render y la sesión se lee una
 * sola vez. Aquí `cache` memoiza como lo hace un render del servidor.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ obtenerUsuario: vi.fn(), createClient: vi.fn() }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <A extends unknown[], R>(f: (...a: A) => R) => {
    let r: { v: R } | undefined;
    return (...a: A) => (r ??= { v: f(...a) }).v;
  },
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: m.obtenerUsuario }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));

import { obtenerUsuarioAdmin } from "@/lib/auth/roles";

beforeEach(() => {
  vi.clearAllMocks();
  m.obtenerUsuario.mockResolvedValue({ id: "u1" });
  const consulta = {
    select: () => consulta,
    eq: () => consulta,
    maybeSingle: async () => ({ data: { nombre: "Jefa", rol: "administradora", activo: true }, error: null }),
  };
  m.createClient.mockResolvedValue({ from: () => consulta });
});

describe("obtenerUsuarioAdmin", () => {
  it("dos llamadas del mismo render leen la sesión una sola vez", async () => {
    const [a, b] = await Promise.all([obtenerUsuarioAdmin(), obtenerUsuarioAdmin()]);
    expect(a).toEqual({ nombre: "Jefa", rol: "administradora", activo: true });
    expect(b).toBe(a);
    expect(m.obtenerUsuario).toHaveBeenCalledTimes(1);
    expect(m.createClient).toHaveBeenCalledTimes(1);
  });
});

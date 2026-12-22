import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Saldo sin sesión (Sección 6 · E2): sin cookie de sesión de Supabase, el
 * checkout no crea cliente ni consulta `saldos_a_favor` (antes lo hacía en
 * cada visita anónima).
 */
vi.mock("server-only", () => ({}));
const estado = vi.hoisted(() => ({
  nombres: [] as string[],
  createClient: vi.fn(),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => estado.nombres.map((name) => ({ name, value: "x" })),
  }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: estado.createClient,
}));

import { tieneCookieDeSesion } from "@/lib/auth/cookie-sesion";
import { obtenerMiSaldoDisponible } from "@/lib/datos/pedidos";

beforeEach(() => {
  estado.nombres = [];
  estado.createClient.mockReset();
});

describe("Unit · tieneCookieDeSesion", () => {
  it.each([
    [[], false],
    [["saskesita_cookies_v1"], false],
    [["sb-abc123-auth-token-code-verifier"], false],
    [["sb-abc123-auth-token"], true],
    [["sb-abc123-auth-token.0", "sb-abc123-auth-token.1"], true],
  ])("con %j responde %s", async (nombres, esperado) => {
    estado.nombres = nombres;
    expect(await tieneCookieDeSesion()).toBe(esperado);
  });
});

describe("Unit · obtenerMiSaldoDisponible", () => {
  it("sin cookie de sesión devuelve 0 sin crear cliente", async () => {
    expect(await obtenerMiSaldoDisponible()).toBe(0);
    expect(estado.createClient).not.toHaveBeenCalled();
  });

  it("con cookie de sesión suma los saldos vigentes", async () => {
    estado.nombres = ["sb-abc123-auth-token"];
    // Primero busca la ficha de la usuaria (B1 T2), luego suma sus saldos
    // vigentes (B2 T4: disponible, con monto y sin vencer).
    const vigentes = [
      { monto: "10.5", estado: "disponible", expira_en: null },
      { monto: 5, estado: "disponible", expira_en: "2999-12-31" },
    ];
    estado.createClient.mockResolvedValue({
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: (tabla: string) => ({
        select: () => ({
          eq: () =>
            tabla === "clientes"
              ? { maybeSingle: async () => ({ data: { id: "c1" }, error: null }) }
              : { eq: () => ({ gt: () => ({ or: async () => ({ data: vigentes }) }) }) },
        }),
      }),
    });
    expect(await obtenerMiSaldoDisponible()).toBe(15.5);
    expect(estado.createClient).toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Rate limiting (hallazgos C-017 IP falsificable y C-018 falla-abierto).
 *
 * `ipDeCabeceras` NO debe confiar en el primer valor de x-forwarded-for (lo
 * pone el cliente); `dentroDelLimite` debe FALLAR-CERRADO ante error de la RPC.
 */

// `server-only` no resuelve en el entorno de test: lo neutralizamos.
vi.mock("server-only", () => ({}));
// Mock de next/headers: el test fija las cabeceras devueltas.
const cabecerasMock = { get: vi.fn() };
vi.mock("next/headers", () => ({
  headers: async () => cabecerasMock,
}));
// La observabilidad usa `server-only` + Sentry: la mockeamos.
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import { ipDeCabeceras, dentroDelLimite } from "@/lib/seguridad/rate-limit";

afterEach(() => {
  cabecerasMock.get.mockReset();
});

/** Simula las cabeceras del request. */
function conCabeceras(mapa: Record<string, string | null>) {
  cabecerasMock.get.mockImplementation(
    (k: string) => mapa[k.toLowerCase()] ?? null,
  );
}

describe("Unit · ipDeCabeceras (C-017)", () => {
  it("prefiere x-real-ip (la IP real que pone el proxy de confianza)", async () => {
    conCabeceras({
      "x-real-ip": "203.0.113.9",
      "x-forwarded-for": "1.1.1.1, 203.0.113.9",
    });
    expect(await ipDeCabeceras()).toBe("203.0.113.9");
  });

  it("sin x-real-ip toma el ÚLTIMO segmento de x-forwarded-for, NO el primero", async () => {
    // El primer valor (evil) lo controla el cliente; el último lo puso el proxy.
    conCabeceras({ "x-forwarded-for": "6.6.6.6, 10.0.0.1, 203.0.113.9" });
    const ip = await ipDeCabeceras();
    expect(ip).toBe("203.0.113.9");
    expect(ip).not.toBe("6.6.6.6"); // no se deja engañar por el extremo cliente
  });

  it("un atacante que rota el primer x-forwarded-for NO cambia la clave", async () => {
    conCabeceras({ "x-forwarded-for": "spoof-1, 203.0.113.9" });
    const a = await ipDeCabeceras();
    conCabeceras({ "x-forwarded-for": "spoof-2, 203.0.113.9" });
    const b = await ipDeCabeceras();
    expect(a).toBe(b); // misma cubeta pese al spoofing → el límite sigue aplicando
  });

  it("sin ninguna cabecera cae a 'desconocido'", async () => {
    conCabeceras({});
    expect(await ipDeCabeceras()).toBe("desconocido");
  });
});

describe("Unit · dentroDelLimite (C-018 falla-cerrado)", () => {
  function fakeSupabase(resp: { data: unknown; error: unknown }) {
    return { rpc: vi.fn().mockResolvedValue(resp) } as never;
  }

  it("permite cuando la RPC dice que está dentro del límite", async () => {
    const ok = await dentroDelLimite(
      fakeSupabase({ data: true, error: null }),
      "k",
      20,
      60,
    );
    expect(ok).toBe(true);
  });

  it("bloquea cuando la RPC dice que se excedió", async () => {
    const ok = await dentroDelLimite(
      fakeSupabase({ data: false, error: null }),
      "k",
      20,
      60,
    );
    expect(ok).toBe(false);
  });

  it("FALLA-CERRADO: ante error de la RPC bloquea (antes abría la puerta)", async () => {
    const ok = await dentroDelLimite(
      fakeSupabase({ data: null, error: { message: "boom" } }),
      "k",
      20,
      60,
    );
    expect(ok).toBe(false);
  });
});

const adminSim = vi.hoisted(() => ({ cliente: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: () => adminSim.cliente }));

describe("Unit · limitePorIp (3g, falla cerrado)", () => {
  it("sin service role bloquea y alerta", async () => {
    const { limitePorIp } = await import("@/lib/seguridad/rate-limit");
    const { capturarError } = await import("@/lib/observabilidad");
    adminSim.cliente = null;
    expect(await limitePorIp("subir", 10, 600)).toBe(false);
    expect(capturarError).toHaveBeenCalledWith(
      "seguridad.rate_limit.sin_clave",
      expect.any(Error),
      { prefijo: "subir" },
    );
  });

  it("con service role consume <prefijo>:<ip>", async () => {
    const { limitePorIp } = await import("@/lib/seguridad/rate-limit");
    const rpc = vi.fn(async () => ({ data: true, error: null }));
    adminSim.cliente = { rpc };
    expect(await limitePorIp("codigo", 5, 900)).toBe(true);
    expect(rpc).toHaveBeenCalledWith("consumir_rate_limit", {
      p_clave: expect.stringMatching(/^codigo:/),
      p_max: 5,
      p_ventana_seg: 900,
    });
  });
});

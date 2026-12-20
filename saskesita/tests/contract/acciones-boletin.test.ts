/**
 * B6 T2 · Contrato de `bajaBoletinAction` (E/P-07, enlace «Darme de baja» de cada
 * boletín) y del fallo de `suscribirBoletinAction`, sin BD:
 *  - la baja es un POST con botón y revisa el origen antes que nada;
 *  - un token que no es uuid va a `?hecho=1` sin llamar la RPC: la respuesta no
 *    revela qué tokens existen (tampoco si la RPC devuelve `false`);
 *  - si la RPC falla o no hay cliente de servidor, va a `?error=1` y avisa a
 *    observabilidad: la página ya no dice «Listo» cuando no se borró nada (la baja
 *    de «Avísame» todavía lo hace).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  exigirMismoOrigen: vi.fn(),
  crearClienteAdmin: vi.fn(),
  rpc: vi.fn(),
  capturarError: vi.fn(),
  limitePorIp: vi.fn(),
  dentroDelLimite: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
vi.mock("@/lib/seguridad/rate-limit", () => ({
  limitePorIp: m.limitePorIp,
  dentroDelLimite: m.dentroDelLimite,
}));
vi.mock("@/lib/datos/config-publica", () => ({
  obtenerConfigCheckout: async () => ({ pedidoConfiableActivo: true }),
}));

import { bajaBoletinAction, suscribirBoletinAction } from "@/lib/datos/acciones-boletin";

const TOKEN = "3f1c2b8a-9d4e-4f6a-8b7c-1a2b3c4d5e6f";

function conToken(token: string): FormData {
  const f = new FormData();
  f.set("token", token);
  return f;
}

/** Corre la baja y devuelve a dónde redirigió. */
async function destinoDe(token: string): Promise<string> {
  const e = await bajaBoletinAction(conToken(token)).then(
    () => new Error("no redirigió"),
    (err: Error) => err,
  );
  const r = /^REDIRECT:(.*)$/.exec(e.message);
  if (!r) throw e;
  return r[1];
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockClear();
  m.exigirMismoOrigen.mockReset();
  m.exigirMismoOrigen.mockResolvedValue(undefined);
  m.rpc.mockReset();
  m.rpc.mockResolvedValue({ data: true, error: null });
  m.crearClienteAdmin.mockReset();
  m.crearClienteAdmin.mockReturnValue({ rpc: m.rpc });
  m.limitePorIp.mockReset();
  m.limitePorIp.mockResolvedValue(true);
  m.dentroDelLimite.mockReset();
  m.dentroDelLimite.mockResolvedValue(true);
});

describe("bajaBoletinAction · enlace «Darme de baja»", () => {
  it("con un token válido llama baja_boletin y va a ?hecho=1", async () => {
    expect(await destinoDe(TOKEN)).toBe(`/boletin/baja/${TOKEN}?hecho=1`);
    expect(m.rpc).toHaveBeenCalledWith("baja_boletin", { p_token: TOKEN });
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("si el token no existe (la RPC da false) responde igual: ?hecho=1", async () => {
    m.rpc.mockResolvedValue({ data: false, error: null });
    expect(await destinoDe(TOKEN)).toBe(`/boletin/baja/${TOKEN}?hecho=1`);
  });

  it.each(["nada", "1; drop table suscriptores", `${TOKEN}x`, "../../panel"])(
    "con un token que no es uuid (%j) va a ?hecho=1 sin llamar la RPC",
    async (token) => {
      expect(await destinoDe(token)).toBe(`/boletin/baja/${encodeURIComponent(token)}?hecho=1`);
      expect(m.crearClienteAdmin).not.toHaveBeenCalled();
      expect(m.rpc).not.toHaveBeenCalled();
    },
  );

  it("si la RPC falla va a ?error=1 y avisa a observabilidad", async () => {
    const error = { message: "boom", code: "XX000" };
    m.rpc.mockResolvedValue({ data: null, error });
    expect(await destinoDe(TOKEN)).toBe(`/boletin/baja/${TOKEN}?error=1`);
    expect(m.capturarError).toHaveBeenCalledWith("boletin.baja.fallo", error);
  });

  it("sin cliente de servidor (falta la clave) va a ?error=1 y avisa a observabilidad", async () => {
    m.crearClienteAdmin.mockReturnValue(null);
    expect(await destinoDe(TOKEN)).toBe(`/boletin/baja/${TOKEN}?error=1`);
    expect(m.capturarError).toHaveBeenCalledWith("boletin.baja.fallo", expect.any(Error));
  });

  it("con otro origen no borra nada ni redirige", async () => {
    m.exigirMismoOrigen.mockRejectedValue(new Error("ORIGEN_INVALIDO"));
    await expect(bajaBoletinAction(conToken(TOKEN))).rejects.toThrow("ORIGEN_INVALIDO");
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.redirect).not.toHaveBeenCalled();
  });
});

describe("suscribirBoletinAction · fallos del servidor", () => {
  const alta = () => {
    const f = new FormData();
    f.set("correo", "qa-boletin@saskesita.test");
    return suscribirBoletinAction({}, f);
  };

  it("llama suscribir_boletin con el cliente de servidor y el correo normalizado", async () => {
    m.rpc.mockResolvedValue({ data: "ok", error: null });
    expect(await alta()).toEqual({ ok: true });
    expect(m.rpc).toHaveBeenCalledWith("suscribir_boletin", { p_email: "qa-boletin@saskesita.test" });
    expect(m.dentroDelLimite).toHaveBeenCalledWith(
      { rpc: m.rpc },
      "boletin:qa-boletin@saskesita.test",
      3,
      86_400,
    );
    expect(m.limitePorIp).toHaveBeenCalledWith("boletin", 10, 3600);
  });

  it("si la RPC falla: mensaje genérico y aviso a observabilidad", async () => {
    const error = { message: "boom", code: "XX000" };
    m.rpc.mockResolvedValue({ data: null, error });
    expect(await alta()).toEqual({ error: "No pudimos suscribirte, intenta de nuevo." });
    expect(m.capturarError).toHaveBeenCalledWith("boletin.suscribir.fallo", error);
  });

  it("sin cliente de servidor: «El boletín no está disponible en este momento.»", async () => {
    m.crearClienteAdmin.mockReturnValue(null);
    expect(await alta()).toEqual({ error: "El boletín no está disponible en este momento." });
    expect(m.rpc).not.toHaveBeenCalled();
  });
});

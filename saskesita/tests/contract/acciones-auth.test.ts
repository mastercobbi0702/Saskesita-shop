/**
 * B1 T7 · Contrato de `iniciarSesion` (F2/4, F2/8):
 *  - cada error trae su mensaje por código (`mensajeErrorLogin`) y el correo
 *    tal como se escribió, para que el formulario no lo borre;
 *  - `email_not_confirmed` se explica: GoTrue revisa la contraseña antes, así
 *    que no revela si la cuenta existe;
 *  - el 429 de Auth y el límite por IP dan «Demasiados intentos…»;
 *  - con éxito y sin destino, el personal va a /panel.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  getAuthenticatorAssuranceLevel: vi.fn(),
  rpc: vi.fn(),
  limitePorIp: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://tienda.test" }),
  cookies: async () => ({ get: () => undefined, set: vi.fn() }),
}));
vi.mock("next/navigation", () => ({ redirect: m.redirect }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: {
      signInWithPassword: m.signInWithPassword,
      mfa: { getAuthenticatorAssuranceLevel: m.getAuthenticatorAssuranceLevel },
    },
    rpc: m.rpc,
  }),
}));
vi.mock("@/lib/seguridad/rate-limit", () => ({
  limitePorIp: m.limitePorIp,
  ipDeCabeceras: async () => "10.45.0.1",
}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));

import { iniciarSesion } from "@/lib/auth/actions";

const CORREO = "ana@correo.mx";
const DEMASIADOS = /^Demasiados intentos\. Espera/;

function formulario(campos: Record<string, string>): FormData {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
}

function fallaCon(error: { code?: string; status?: number; message?: string }) {
  m.signInWithPassword.mockResolvedValue({
    data: { user: null, session: null },
    error: { message: "Auth", ...error },
  });
}

beforeEach(() => {
  for (const f of Object.values(m)) f.mockClear();
  m.signInWithPassword.mockReset();
  m.getAuthenticatorAssuranceLevel.mockReset();
  m.rpc.mockReset();
  m.limitePorIp.mockReset();
  m.limitePorIp.mockResolvedValue(true);
});

describe("iniciarSesion · errores con mensaje y sin borrar el correo", () => {
  it("invalid_credentials: «Correo o contraseña incorrectos.» y devuelve el correo", async () => {
    fallaCon({ code: "invalid_credentials", status: 400 });
    const r = await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "mala" }));
    expect(r).toEqual({ error: "Correo o contraseña incorrectos.", correo: CORREO });
    expect(m.signInWithPassword).toHaveBeenCalledWith(
      expect.objectContaining({ email: CORREO, password: "mala" }),
    );
  });

  it("email_not_confirmed: le pide abrir el enlace del correo", async () => {
    fallaCon({ code: "email_not_confirmed", status: 400 });
    const r = await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "buena1234" }));
    expect(r).toEqual({
      error:
        "Aún no confirmas tu correo. Abre el enlace que te enviamos (revisa también tu carpeta de spam).",
      correo: CORREO,
    });
  });

  it("status 429 de Auth: «Demasiados intentos…»", async () => {
    fallaCon({ code: "over_request_rate_limit", status: 429 });
    const r = await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "mala" }));
    expect(r.error).toMatch(DEMASIADOS);
    expect(r.correo).toBe(CORREO);
  });

  it("límite por IP agotado (F2/8): «Demasiados intentos…» sin tocar Auth", async () => {
    m.limitePorIp.mockResolvedValue(false);
    const r = await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "mala" }));
    expect(r.error).toMatch(DEMASIADOS);
    expect(r.correo).toBe(CORREO);
    expect(m.limitePorIp).toHaveBeenCalledWith("login", 10, 60);
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("correo mal escrito: lo devuelve tal cual para corregirlo", async () => {
    const r = await iniciarSesion({}, formulario({ correo: "ana@", contrasena: "x" }));
    expect(r).toEqual({ error: "Escribe un correo electrónico válido.", correo: "ana@" });
    expect(m.signInWithPassword).not.toHaveBeenCalled();
  });

  it("sin contraseña: pide los dos campos y conserva el correo", async () => {
    const r = await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "" }));
    expect(r).toEqual({ error: "Escribe tu correo y tu contraseña.", correo: CORREO });
  });
});

describe("iniciarSesion · éxito", () => {
  function entraBien(soyPersonal: boolean) {
    m.signInWithPassword.mockResolvedValue({
      data: { user: { id: "u1" }, session: { access_token: "jwt" } },
      error: null,
    });
    m.rpc.mockResolvedValue({ data: soyPersonal, error: null });
    m.getAuthenticatorAssuranceLevel.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal1" },
      error: null,
    });
  }

  it("sin destino y con soy_personal en true: redirect(\"/panel\")", async () => {
    entraBien(true);
    await expect(
      iniciarSesion({}, formulario({ correo: CORREO, contrasena: "buena1234" })),
    ).rejects.toThrow("REDIRECT:/panel");
    expect(m.rpc).toHaveBeenCalledWith("soy_personal");
    expect(m.redirect).toHaveBeenCalledWith("/panel");
  });

  it("sin destino y siendo clienta: redirect(\"/cuenta\")", async () => {
    entraBien(false);
    await expect(
      iniciarSesion({}, formulario({ correo: CORREO, contrasena: "buena1234" })),
    ).rejects.toThrow("REDIRECT:/cuenta");
  });
});

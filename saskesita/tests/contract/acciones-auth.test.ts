/**
 * B1 T7 · Contrato de `iniciarSesion` (F2/4, F2/8):
 *  - cada error trae su mensaje por código (`mensajeErrorLogin`) y el correo
 *    tal como se escribió, para que el formulario no lo borre;
 *  - `email_not_confirmed` se explica: GoTrue revisa la contraseña antes, así
 *    que no revela si la cuenta existe;
 *  - el 429 de Auth y el límite por IP dan «Demasiados intentos…»;
 *  - con éxito y sin destino, el personal va a /panel.
 *
 * B1 T8 · Contrato de `registrarse` (F1/2, F1/4, F1/5, F1/8):
 *  - las revisiones del servidor (aviso, correo, contraseña corta) y cada
 *    error de Auth regresan el nombre y el correo tal como se escribieron;
 *  - cada código de Auth tiene su mensaje (`mensajeErrorRegistro`); el correo
 *    repetido da la pista de Google, venga como error o con `identities=[]`;
 *  - con sesión va a /cuenta y sin sesión (confirmación por correo) a
 *    /revisa-tu-correo.
 *
 * B1 T10 · Contrato de `actualizarContrasena` y `solicitarRecuperacion`
 * (F4/4, F4/6, F4/8, F9/3):
 *  - cada error de Auth al cambiar la contraseña trae su mensaje por código
 *    (`mensajeErrorContrasena`), también el de la 2FA pendiente;
 *  - la contraseña corta se revisa en el servidor, sin tocar Auth;
 *  - con éxito cierra TODAS las sesiones (`scope: "global"`) y luego va a
 *    /login?reset=ok;
 *  - /recuperar tiene su límite por IP.
 *
 * B1 T11 · Contrato de `cerrarSesion` (F9/1-2, PANT-CUENTA/1):
 *  - cierra solo la sesión de este aparato (`scope: "local"`): salir en el
 *    celular ya no saca a la clienta de la computadora;
 *  - luego va a /login.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  getUser: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn(),
  resetPasswordForEmail: vi.fn(),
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
      signUp: m.signUp,
      getUser: m.getUser,
      updateUser: m.updateUser,
      signOut: m.signOut,
      resetPasswordForEmail: m.resetPasswordForEmail,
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

import {
  actualizarContrasena,
  cerrarSesion,
  iniciarSesion,
  registrarse,
  solicitarRecuperacion,
} from "@/lib/auth/actions";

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
  m.signUp.mockReset();
  m.getUser.mockReset();
  m.updateUser.mockReset();
  m.signOut.mockReset();
  m.signOut.mockResolvedValue({ error: null });
  m.resetPasswordForEmail.mockReset();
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

describe("registrarse · revisiones del servidor (F1/2) sin borrar lo escrito", () => {
  const NOMBRE = "Ana Prueba";
  const valido = {
    nombre: NOMBRE,
    correo: CORREO,
    contrasena: "Segura1234",
    acepta_aviso: "si",
  };

  it("sin aceptar el aviso: lo pide y devuelve nombre y correo", async () => {
    const { acepta_aviso: _sin, ...resto } = valido;
    const r = await registrarse({}, formulario(resto));
    expect(r).toEqual({
      error: "Debes aceptar el Aviso de Privacidad para crear tu cuenta.",
      nombre: NOMBRE,
      correo: CORREO,
    });
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it("correo inválido: lo devuelve tal cual para corregirlo", async () => {
    const r = await registrarse({}, formulario({ ...valido, correo: "ana@" }));
    expect(r).toEqual({
      error: "Escribe un correo electrónico válido.",
      nombre: NOMBRE,
      correo: "ana@",
    });
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it("contraseña de 7 caracteres: pide 8 y conserva nombre y correo", async () => {
    const r = await registrarse({}, formulario({ ...valido, contrasena: "Abc1234" }));
    expect(r).toEqual({
      error: "La contraseña debe tener al menos 8 caracteres.",
      nombre: NOMBRE,
      correo: CORREO,
    });
    expect(m.signUp).not.toHaveBeenCalled();
  });

  it("límite por IP agotado (F1/8): «Demasiados intentos…» sin tocar Auth", async () => {
    m.limitePorIp.mockResolvedValue(false);
    const r = await registrarse({}, formulario(valido));
    expect(r.error).toMatch(DEMASIADOS);
    expect(r.nombre).toBe(NOMBRE);
    expect(r.correo).toBe(CORREO);
    expect(m.limitePorIp).toHaveBeenCalledWith("registro", 5, 60);
    expect(m.signUp).not.toHaveBeenCalled();
  });
});

describe("registrarse · errores de Auth por código (F1/4)", () => {
  const NOMBRE = "Ana Prueba";
  const valido = {
    nombre: NOMBRE,
    correo: CORREO,
    contrasena: "Segura1234",
    acepta_aviso: "si",
  };
  const YA_REGISTRADO =
    "Ese correo ya está registrado. Inicia sesión o recupera tu contraseña. Si te registraste con Google, usa «Continuar con Google».";

  function registroFallaCon(error: { code?: string; status?: number }) {
    m.signUp.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: "Auth", ...error },
    });
  }

  it.each([
    ["user_already_exists", 422],
    ["email_exists", 422],
  ])("%s: correo ya registrado, con la pista de Google", async (code, status) => {
    registroFallaCon({ code, status });
    const r = await registrarse({}, formulario(valido));
    expect(r).toEqual({ error: YA_REGISTRADO, nombre: NOMBRE, correo: CORREO });
  });

  it("identities=[] (correo repetido con confirmación encendida): el mismo mensaje", async () => {
    m.signUp.mockResolvedValue({
      data: { user: { id: "fantasma", identities: [] }, session: null },
      error: null,
    });
    const r = await registrarse({}, formulario(valido));
    expect(r).toEqual({ error: YA_REGISTRADO, nombre: NOMBRE, correo: CORREO });
    expect(m.redirect).not.toHaveBeenCalled();
  });

  it("weak_password: explica cómo hacerla más segura", async () => {
    registroFallaCon({ code: "weak_password", status: 422 });
    const r = await registrarse({}, formulario(valido));
    expect(r).toEqual({
      error:
        "Esa contraseña es fácil de adivinar. Usa al menos 8 caracteres y mezcla letras y números.",
      nombre: NOMBRE,
      correo: CORREO,
    });
  });

  it.each([
    ["over_email_send_rate_limit", 429],
    ["over_request_rate_limit", 429],
  ])("%s (429): «Demasiados intentos…»", async (code, status) => {
    registroFallaCon({ code, status });
    const r = await registrarse({}, formulario(valido));
    expect(r.error).toMatch(DEMASIADOS);
    expect(r.nombre).toBe(NOMBRE);
    expect(r.correo).toBe(CORREO);
  });

  it("signup_disabled: no hay cuentas nuevas, pero se puede comprar sin cuenta", async () => {
    registroFallaCon({ code: "signup_disabled", status: 422 });
    const r = await registrarse({}, formulario(valido));
    expect(r).toEqual({
      error: "Por ahora no estamos abriendo cuentas nuevas. Puedes comprar sin cuenta.",
      nombre: NOMBRE,
      correo: CORREO,
    });
  });

  it("captcha_failed: pide recargar la página", async () => {
    registroFallaCon({ code: "captcha_failed", status: 400 });
    const r = await registrarse({}, formulario(valido));
    expect(r).toEqual({
      error:
        "No pudimos comprobar que eres una persona. Recarga la página e inténtalo otra vez.",
      nombre: NOMBRE,
      correo: CORREO,
    });
  });
});

describe("registrarse · éxito", () => {
  const valido = {
    nombre: "Ana Prueba",
    correo: CORREO,
    contrasena: "Segura1234",
    acepta_aviso: "si",
  };

  it("con sesión (sin confirmación por correo): redirect(\"/cuenta\")", async () => {
    m.signUp.mockResolvedValue({
      data: {
        user: { id: "u2", identities: [{ id: "i1" }] },
        session: { access_token: "jwt" },
      },
      error: null,
    });
    await expect(registrarse({}, formulario(valido))).rejects.toThrow("REDIRECT:/cuenta");
    expect(m.signUp).toHaveBeenCalledWith(
      expect.objectContaining({
        email: CORREO,
        password: "Segura1234",
        options: expect.objectContaining({
          data: { nombre: "Ana Prueba" },
          emailRedirectTo: "https://tienda.test/auth/callback",
        }),
      }),
    );
  });

  it("sin sesión (hay que confirmar el correo, F1/5): redirect(\"/revisa-tu-correo\")", async () => {
    m.signUp.mockResolvedValue({
      data: { user: { id: "u3", identities: [{ id: "i1" }] }, session: null },
      error: null,
    });
    await expect(registrarse({}, formulario(valido))).rejects.toThrow(
      "REDIRECT:/revisa-tu-correo",
    );
  });
});

describe("actualizarContrasena · errores de Auth por código (T10)", () => {
  const NUEVA = "OtraClave5678!";
  const dosVeces = { contrasena: NUEVA, confirmar: NUEVA };

  function cambioFallaCon(error: { code?: string; status?: number }) {
    m.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    m.updateUser.mockResolvedValue({
      data: { user: null },
      error: { message: "Auth", ...error },
    });
  }

  it("same_password: la nueva debe ser distinta de la anterior", async () => {
    cambioFallaCon({ code: "same_password", status: 422 });
    const r = await actualizarContrasena({}, formulario(dosVeces));
    expect(r).toEqual({ error: "La contraseña nueva debe ser distinta de la anterior." });
    expect(m.updateUser).toHaveBeenCalledWith({ password: NUEVA });
    expect(m.signOut).not.toHaveBeenCalled();
  });

  it("weak_password: el mismo mensaje que en el registro", async () => {
    cambioFallaCon({ code: "weak_password", status: 422 });
    const r = await actualizarContrasena({}, formulario(dosVeces));
    expect(r).toEqual({
      error:
        "Esa contraseña es fácil de adivinar. Usa al menos 8 caracteres y mezcla letras y números.",
    });
  });

  it("insufficient_aal (2FA pendiente): pide el código de la aplicación de autenticación", async () => {
    cambioFallaCon({ code: "insufficient_aal", status: 403 });
    const r = await actualizarContrasena({}, formulario(dosVeces));
    expect(r).toEqual({
      error: "Antes de cambiarla, escribe el código de tu aplicación de autenticación.",
    });
    expect(m.signOut).not.toHaveBeenCalled();
  });

  it("reauthentication_needed: pide un enlace nuevo", async () => {
    cambioFallaCon({ code: "reauthentication_needed", status: 400 });
    const r = await actualizarContrasena({}, formulario(dosVeces));
    expect(r).toEqual({
      error: "Por seguridad, pide un enlace nuevo para cambiar tu contraseña.",
    });
  });

  it("status 429 de Auth: «Demasiados intentos…»", async () => {
    cambioFallaCon({ code: "over_request_rate_limit", status: 429 });
    const r = await actualizarContrasena({}, formulario(dosVeces));
    expect(r.error).toMatch(DEMASIADOS);
  });
});

describe("actualizarContrasena · revisiones del servidor y éxito (T10)", () => {
  it("7 caracteres (F4/4): pide 8 sin tocar Auth", async () => {
    const r = await actualizarContrasena(
      {},
      formulario({ contrasena: "Abc1234", confirmar: "Abc1234" }),
    );
    expect(r).toEqual({ error: "La contraseña debe tener al menos 8 caracteres." });
    expect(m.getUser).not.toHaveBeenCalled();
    expect(m.updateUser).not.toHaveBeenCalled();
  });

  it("éxito (F9/3): cierra todas las sesiones y luego va a /login?reset=ok", async () => {
    m.getUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    m.updateUser.mockResolvedValue({ data: { user: { id: "u1" } }, error: null });
    await expect(
      actualizarContrasena(
        {},
        formulario({ contrasena: "OtraClave5678!", confirmar: "OtraClave5678!" }),
      ),
    ).rejects.toThrow("REDIRECT:/login?reset=ok");
    expect(m.signOut).toHaveBeenCalledWith({ scope: "global" });
    expect(m.signOut.mock.invocationCallOrder[0]).toBeLessThan(
      m.redirect.mock.invocationCallOrder[0],
    );
  });
});

describe("solicitarRecuperacion · límite por IP (F4/8, T10)", () => {
  it("límite agotado: «Demasiados intentos…» sin mandar correo", async () => {
    m.limitePorIp.mockResolvedValue(false);
    const r = await solicitarRecuperacion({}, formulario({ correo: CORREO }));
    expect(r.error).toMatch(DEMASIADOS);
    expect(m.limitePorIp).toHaveBeenCalledWith("recuperar", 5, 300);
    expect(m.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(m.redirect).not.toHaveBeenCalled();
  });
});

describe("cerrarSesion · solo en este aparato (F9/1-2, T11)", () => {
  it("cierra la sesión con scope local y luego va a /login", async () => {
    await expect(cerrarSesion()).rejects.toThrow("REDIRECT:/login");
    expect(m.signOut).toHaveBeenCalledTimes(1);
    expect(m.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(m.signOut.mock.invocationCallOrder[0]).toBeLessThan(
      m.redirect.mock.invocationCallOrder[0],
    );
    expect(m.redirect).toHaveBeenCalledWith("/login");
  });
});

describe("captcha (F1/9, B7-bis T3): el código de Turnstile llega a Auth", () => {
  const CODIGO = "codigo-de-turnstile";

  it("iniciarSesion lo manda con el inicio de sesión", async () => {
    fallaCon({ code: "invalid_credentials", status: 400 });
    await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "mala", captchaToken: ` ${CODIGO} ` }));
    expect(m.signInWithPassword).toHaveBeenCalledWith({
      email: CORREO,
      password: "mala",
      options: { captchaToken: CODIGO },
    });
  });

  it("registrarse lo manda con el alta", async () => {
    m.signUp.mockResolvedValue({
      data: { user: { id: "u4", identities: [{ id: "i1" }] }, session: null },
      error: null,
    });
    const alta = { nombre: "Ana Prueba", correo: CORREO, contrasena: "Segura1234", acepta_aviso: "si" };
    await expect(registrarse({}, formulario({ ...alta, captchaToken: CODIGO }))).rejects.toThrow(
      "REDIRECT:/revisa-tu-correo",
    );
    expect(m.signUp).toHaveBeenCalledWith(
      expect.objectContaining({ options: expect.objectContaining({ captchaToken: CODIGO }) }),
    );
  });

  it("solicitarRecuperacion lo manda con el correo de recuperación", async () => {
    m.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    await expect(solicitarRecuperacion({}, formulario({ correo: CORREO, captchaToken: CODIGO }))).rejects.toThrow(
      "REDIRECT:/recuperar?enviado=1",
    );
    expect(m.resetPasswordForEmail).toHaveBeenCalledWith(
      CORREO,
      expect.objectContaining({ captchaToken: CODIGO }),
    );
  });

  it("sin captcha no manda ningún código", async () => {
    fallaCon({ code: "invalid_credentials", status: 400 });
    await iniciarSesion({}, formulario({ correo: CORREO, contrasena: "mala" }));
    expect(m.signInWithPassword).toHaveBeenCalledWith({ email: CORREO, password: "mala", options: undefined });
  });
});

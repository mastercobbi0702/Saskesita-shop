/**
 * B7-bis T3 · F1/9 (área 1 de la matriz): con el captcha (Turnstile) activo, el botón de
 * /login, /registro y /recuperar espera la verificación: nace deshabilitado y el formulario
 * lleva el `captchaToken` vacío hasta que Turnstile lo resuelve. Sin la llave pública, el
 * captcha no se pinta y el botón no espera nada.
 *
 * La verificación del lado de Supabase Auth (Turnstile con su secreto) no se prueba en local:
 * pide `[auth.captcha]` en `supabase/config.toml`, que no se sube (skip-worktree), y el
 * script de Cloudflare viene de fuera. Que la acción mande el código a Auth lo prueba
 * tests/contract/acciones-auth.test.ts.
 *
 * Sin jsdom: HTML estático, con las acciones simuladas. La llave pública se fija ANTES de
 * importar los formularios (Captcha la lee al cargarse, como la deja el build de Next). La
 * llave es la de prueba que publica Cloudflare (siempre pasa), no una real.
 */
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/actions", () => ({
  iniciarSesion: vi.fn(),
  registrarse: vi.fn(),
  solicitarRecuperacion: vi.fn(),
}));

const LLAVE_DE_PRUEBA = "1x00000000000000000000AA";

type Formulario = { ruta: string; boton: string; cargar: () => Promise<ComponentType> };

const FORMULARIOS: Formulario[] = [
  {
    ruta: "/login",
    boton: "Iniciar sesión",
    cargar: async () => (await import("@/app/(auth)/_componentes/formulario-login")).FormularioLogin,
  },
  {
    ruta: "/registro",
    boton: "Crear cuenta",
    cargar: async () => (await import("@/app/(auth)/_componentes/formulario-registro")).FormularioRegistro,
  },
  {
    ruta: "/recuperar",
    boton: "Enviar enlace",
    cargar: async () => (await import("@/app/(auth)/_componentes/formulario-recuperar")).FormularioRecuperar,
  },
];

/** HTML del formulario con la llave pública dada («» = captcha apagado). */
async function html(f: Formulario, llave: string): Promise<string> {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", llave);
  return renderToStaticMarkup(createElement(await f.cargar()));
}

/** La etiqueta `<button type="submit" …>` del formulario y su texto. */
function botonEnviar(h: string): { etiqueta: string; texto: string } {
  const m = h.match(/<button type="submit"([^>]*)>([^<]*)<\/button>/);
  if (!m) throw new Error("el formulario no tiene botón de enviar");
  return { etiqueta: m[1], texto: m[2] };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each(FORMULARIOS)("captcha en $ruta", (f) => {
  it("con Turnstile activo, el botón espera la verificación con el código vacío", async () => {
    const h = await html(f, LLAVE_DE_PRUEBA);
    const boton = botonEnviar(h);
    expect(boton.texto).toBe(f.boton);
    expect(boton.etiqueta).toMatch(/\sdisabled=""/);
    // El token viaja en el formulario (Server Action) y nace vacío.
    expect(h).toContain('<input type="hidden" name="captchaToken" value=""/>');
  });

  it("sin la llave pública no hay captcha y el botón no espera", async () => {
    const h = await html(f, "");
    const boton = botonEnviar(h);
    expect(boton.texto).toBe(f.boton);
    expect(boton.etiqueta).not.toMatch(/\sdisabled=""/);
    expect(h).not.toContain("captchaToken");
  });
});

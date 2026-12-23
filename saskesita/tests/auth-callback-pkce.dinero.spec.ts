/**
 * E2E · H7 (F3/1, PANT-AUTH/2): /auth/callback canjea un code PKCE VÁLIDO.
 *
 * Google no existe en la pila local, pero el callback canjea igual cualquier
 * code PKCE (`exchangeCodeForSession`). La prueba pulsa el «Continuar con
 * Google» de verdad: la acción `iniciarSesionSocial` guarda el code_verifier
 * en una cookie del navegador y lo manda a
 * `/auth/v1/authorize?provider=google&redirect_to=…&code_challenge=…`. Esa
 * navegación se intercepta (Google no se toca).
 *
 * «Autorizar en Google» lo hace el GoTrue local con el MISMO code_challenge,
 * por el enlace mágico con PKCE (`/auth/v1/otp`): el correo sale al Mailpit
 * de la pila, su enlace `/auth/v1/verify?token=pkce_…` responde con la
 * redirección `?code=…`, y ese code se abre en el `redirect_to` que pidió el
 * botón, como lo haría Google al volver. La pila local cambia ese
 * `redirect_to` por su site_url (`http://127.0.0.1:3000`, que no es la tienda
 * de la prueba), así que se toma el code de la redirección y se abre en el
 * callback que pidió el botón, como el correo de recuperación de
 * cuenta-acceso.dinero.spec.ts.
 *
 * Con `enable_confirmations = false` (config.toml) el GoTrue local no cuenta
 * estos correos contra `email_sent = 2` por hora (comprobado: varios enlaces
 * seguidos llegan).
 *
 * El proveedor «google» de la ficha de una cuenta nueva de Google lo pone
 * GoTrue al crearla y lo caracteriza tests/integracion/cuenta-ficha-google.test.ts;
 * por el enlace mágico la cuenta nueva nace con «email», así que aquí se
 * revisa que la ficha nazca una sola vez, con su correo y su nombre.
 *
 * Cada prueba usa correos con la MARCA, su propio contexto e IP
 * (`nuevoContexto`) y `limpiarTodo` borra todo al final.
 */
import "./helpers/setup-ws";
import type { Cookie, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, entorno, MARCA } from "./helpers/entorno";
import { nuevoContexto } from "./helpers/acceso";
import { borrarCorreosPara, correosPara, urlMailpit } from "./helpers/mailpit";
import { limpiarTodo } from "./helpers/siembra";

/** Lo que deja el botón de Google: el reto PKCE, el regreso y la cookie del verificador. */
interface SalidaAGoogle {
  codeChallenge: string;
  redirectTo: string;
  verificador: Cookie;
}

/**
 * Abre `ruta`, pulsa «Continuar con Google» e intercepta la ida a Google
 * (`/auth/v1/authorize`). Devuelve el reto PKCE y el `redirect_to` que mandó
 * la tienda, y la cookie del code_verifier que dejó en el navegador.
 */
async function pulsarGoogle(page: Page, ruta: string): Promise<SalidaAGoogle> {
  let autorizar = "";
  await page.route(/\/auth\/v1\/authorize\?/, (route) => {
    autorizar = route.request().url();
    return route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Google (simulado)</title>",
    });
  });
  await page.goto(ruta);
  await page.getByRole("button", { name: "Continuar con Google" }).click();
  await expect.poll(() => autorizar, { message: "El botón no fue a Google" }).not.toBe("");

  const url = new URL(autorizar);
  expect(url.searchParams.get("provider")).toBe("google");
  expect(url.searchParams.get("code_challenge_method")).toBe("s256");
  const codeChallenge = url.searchParams.get("code_challenge") ?? "";
  expect(codeChallenge).not.toBe("");

  const verificador = (await page.context().cookies()).find((c) =>
    c.name.endsWith("-auth-token-code-verifier"),
  );
  expect(verificador, "El botón no dejó la cookie del code_verifier").toBeDefined();
  return { codeChallenge, redirectTo: url.searchParams.get("redirect_to") ?? "", verificador: verificador! };
}

/**
 * El GoTrue local emite un code para `codeChallenge` por el enlace mágico con
 * PKCE: pide el enlace, lo lee del Mailpit y abre `/auth/v1/verify` sin
 * seguir su redirección, de donde sale el `code`.
 */
async function codeDeGoTrue(
  email: string,
  codeChallenge: string,
  redirectTo: string,
  datos?: Record<string, string>,
): Promise<string> {
  await borrarCorreosPara(email);
  const pedido = await fetch(`${entorno.url}/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: "POST",
    headers: { apikey: entorno.anonKey, "content-type": "application/json" },
    body: JSON.stringify({
      email,
      create_user: true,
      data: datos,
      code_challenge: codeChallenge,
      code_challenge_method: "s256",
    }),
  });
  expect(pedido.status, await pedido.clone().text()).toBe(200);

  let html = "";
  await expect
    .poll(
      async () => {
        const [correo] = await correosPara(email);
        if (!correo) return "";
        const r = await fetch(`${urlMailpit()}/api/v1/message/${correo.ID}`);
        html = ((await r.json()) as { HTML: string }).HTML ?? "";
        return html;
      },
      { timeout: 15_000, message: `No llegó el enlace mágico de ${email} al Mailpit` },
    )
    .not.toBe("");
  const enlace = (html.match(/href="([^"]*\/auth\/v1\/verify[^"]*)"/)?.[1] ?? "").replaceAll("&amp;", "&");
  // `pkce_`: GoTrue guardó el reto y canjeará el code solo con su verificador.
  expect(new URL(enlace).searchParams.get("token")).toMatch(/^pkce_/);

  const verificar = await fetch(enlace, { redirect: "manual" });
  expect(verificar.status).toBe(303);
  const code = new URL(verificar.headers.get("location") ?? "", entorno.url).searchParams.get("code") ?? "";
  expect(code).not.toBe("");
  return code;
}

/** El regreso de Google: el `redirect_to` que pidió el botón con el `code`. */
function regresoConCode(redirectTo: string, code: string): string {
  const url = new URL(redirectTo);
  url.searchParams.set("code", code);
  return url.toString();
}

/**
 * Abre el regreso y devuelve a dónde mandó el callback MISMO (su `Location`).
 * Mirar solo la URL final no basta: si el callback canjea el code pero manda
 * a /login?error=auth, la guardia del proxy ve la sesión y la pasa a /cuenta.
 */
async function abrirRegreso(page: Page, url: string): Promise<string> {
  const callback = page.waitForResponse((r) => new URL(r.url()).pathname === "/auth/callback");
  await page.goto(url);
  return (await callback).headers()["location"] ?? "";
}

test.describe("E2E · Regreso de Google por /auth/callback con un code PKCE (H7)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("Clienta nueva desde /registro: el callback canjea el code, llega a /cuenta con su ficha y el mismo code ya no sirve (F3/1, PANT-AUTH/2)", async ({
    browser,
    baseURL,
  }) => {
    const email = `${MARCA}-gpkce-${Date.now().toString(36)}@saskesita.test`;
    const navegador = await nuevoContexto(browser);
    const otro = await nuevoContexto(browser);
    try {
      const page = await navegador.newPage();
      const google = await pulsarGoogle(page, "/registro");
      expect(google.redirectTo).toBe(`${baseURL}/auth/callback`);

      const code = await codeDeGoTrue(email, google.codeChallenge, google.redirectTo, {
        full_name: "Gaby Google",
      });
      // Otro navegador con el MISMO code_verifier: para el reúso de abajo.
      await otro.addCookies([google.verificador]);

      const regreso = regresoConCode(google.redirectTo, code);
      expect(await abrirRegreso(page, regreso)).toBe(`${baseURL}/cuenta`);
      await expect(page).toHaveURL(/\/cuenta$/);
      // El code_verifier se gasta con el canje.
      expect((await navegador.cookies()).map((c) => c.name)).not.toContain(google.verificador.name);

      // Su sesión es la de la cuenta nueva, con la ficha que nació al crearla.
      await page.goto("/cuenta/datos");
      await expect(page.getByRole("textbox", { name: "Correo electrónico" })).toHaveValue(email);
      await expect(page.getByRole("textbox", { name: "Nombre" })).toHaveValue("Gaby Google");
      const fichas = await admin().from("clientes").select("email, nombre").eq("email", email);
      expect(fichas.error).toBeNull();
      expect(fichas.data).toEqual([{ email, nombre: "Gaby Google" }]);

      // El mismo code otra vez, aun con el verificador correcto: no deja sesión.
      const reuso = await otro.newPage();
      expect(await abrirRegreso(reuso, regreso)).toBe(`${baseURL}/login?error=auth`);
      await expect(reuso).toHaveURL(/\/login\?error=auth$/);
      await reuso.goto("/cuenta");
      await expect(reuso).toHaveURL(/\/login\?redirect=%2Fcuenta$/);
    } finally {
      await navegador.close();
      await otro.close();
      await borrarCorreosPara(email);
    }
  });

  test("Cuenta de Google que ya existía, desde /login?redirect=/cuenta/datos: el code la deja en ese destino (F3/1, PANT-AUTH/2)", async ({
    browser,
    baseURL,
  }) => {
    const email = `${MARCA}-gpkce-${Date.now().toString(36)}@saskesita.test`;
    const { data, error } = await admin().auth.admin.createUser({
      email,
      password: "Prueba1234!",
      email_confirm: true,
      app_metadata: { provider: "google", providers: ["google"] },
      user_metadata: { full_name: "Gaby" },
    });
    expect(error).toBeNull();
    // Como en cuenta-acceso.dinero.spec.ts (F3/5): admin.createUser deja
    // proveedor_login='email' y con Google de verdad ya viene «google».
    const ficha = await admin()
      .from("clientes")
      .update({ proveedor_login: "google" })
      .eq("auth_user_id", data.user!.id);
    expect(ficha.error).toBeNull();

    const navegador = await nuevoContexto(browser);
    try {
      const page = await navegador.newPage();
      const google = await pulsarGoogle(page, "/login?redirect=/cuenta/datos");
      const regreso = new URL(google.redirectTo);
      expect(`${regreso.origin}${regreso.pathname}`).toBe(`${baseURL}/auth/callback`);
      expect(regreso.searchParams.get("next")).toBe("/cuenta/datos");

      const code = await codeDeGoTrue(email, google.codeChallenge, google.redirectTo);
      expect(await abrirRegreso(page, regresoConCode(google.redirectTo, code))).toBe(`${baseURL}/cuenta/datos`);
      await expect(page).toHaveURL(/\/cuenta\/datos$/);
      await expect(page.getByRole("textbox", { name: "Correo electrónico" })).toHaveValue(email);
      await expect(page.getByText("Conectado con Google")).toBeVisible();
    } finally {
      await navegador.close();
      await borrarCorreosPara(email);
    }
  });
});

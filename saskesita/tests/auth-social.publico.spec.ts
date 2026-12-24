import { test, expect } from "./fixtures";

/**
 * Autenticación social (`BotonesSociales`) y callback de OAuth
 * (`/auth/callback`), sin sesión.
 *
 * Por decisión de producto el acceso social es SOLO con Google: se verifica
 * que el botón de Google exista y esté habilitado, y que NO haya botón de
 * Facebook.
 *
 * IMPORTANTE: NO se hace clic en el botón social (el flujo OAuth real depende
 * del proveedor externo, que no existe en el entorno local).
 *
 * Del callback se prueba el camino de error: sin `code`/`token_hash` (o con un
 * `code` o un `token_hash` inválidos) el route handler redirige a
 * `/login?error=auth` — nunca un error 500. Los `token_hash` válidos (B1 T9)
 * se prueban en `cuenta-acceso.dinero.spec.ts` y el `code` PKCE válido en
 * `auth-callback-pkce.dinero.spec.ts` (H7), que siembran cuentas.
 */

/** Botón de Google visible/habilitado y SIN botón de Facebook. */
async function esperarBotonSocial(page: import("@playwright/test").Page) {
  const google = page.getByRole("button", { name: "Continuar con Google" });

  await expect(google).toBeVisible();
  await expect(google).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Continuar con Facebook" }),
  ).toHaveCount(0);
}

test.describe("Botón de acceso social (solo Google)", () => {
  test("/login muestra 'Continuar con Google' habilitado y sin Facebook", async ({
    page,
  }) => {
    await page.goto("/login");
    await esperarBotonSocial(page);
  });

  test("/registro muestra el mismo botón social habilitado", async ({
    page,
  }) => {
    await page.goto("/registro");
    await esperarBotonSocial(page);
  });
});

test.describe("Callback de OAuth (/auth/callback)", () => {
  test("sin parámetros redirige a /login?error=auth sin romper (no 500)", async ({
    page,
  }) => {
    const respuesta = await page.goto("/auth/callback");

    // La respuesta final (tras la redirección) es una página válida, no un 500.
    expect(respuesta?.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/login\?error=auth$/);
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
  });

  test("con un code inválido también vuelve a /login?error=auth", async ({
    page,
  }) => {
    // El canje del code falla contra la Supabase local → misma redirección.
    const respuesta = await page.goto("/auth/callback?code=qa-code-invalido");

    expect(respuesta?.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/login\?error=auth$/);
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
  });

  test("con un token_hash de confirmación inválido también vuelve a /login?error=auth", async ({
    page,
  }) => {
    // Es el enlace de la plantilla de confirmación (B1 T9) con un hash que no
    // existe: `verifyOtp` falla y no se crea sesión.
    const respuesta = await page.goto(
      "/auth/callback?token_hash=qa-hash-invalido&type=email",
    );

    expect(respuesta?.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/login\?error=auth$/);
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
  });
});

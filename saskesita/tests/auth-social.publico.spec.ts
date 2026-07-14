import { test, expect } from "./fixtures";

/**
 * Autenticación social (`BotonesSociales`) y callback de OAuth
 * (`/auth/callback`), sin sesión.
 *
 * IMPORTANTE: NO se hace clic en los botones sociales (el flujo OAuth real
 * depende de proveedores externos que no existen en el entorno local); solo se
 * comprueba que existen y están habilitados en `/login` y `/registro`.
 *
 * Del callback se prueba el camino de error: sin `code`/`token_hash` (o con un
 * `code` inválido) el route handler redirige a `/login?error=auth` — nunca un
 * error 500.
 */

/** Los dos botones sociales, visibles y habilitados en la página actual. */
async function esperarBotonesSociales(page: import("@playwright/test").Page) {
  const google = page.getByRole("button", { name: "Continuar con Google" });
  const facebook = page.getByRole("button", { name: "Continuar con Facebook" });

  await expect(google).toBeVisible();
  await expect(google).toBeEnabled();
  await expect(facebook).toBeVisible();
  await expect(facebook).toBeEnabled();
}

test.describe("Botones de acceso social", () => {
  test("/login muestra 'Continuar con Google' y 'Continuar con Facebook' habilitados", async ({
    page,
  }) => {
    await page.goto("/login");
    await esperarBotonesSociales(page);
  });

  test("/registro muestra los mismos botones sociales habilitados", async ({
    page,
  }) => {
    await page.goto("/registro");
    await esperarBotonesSociales(page);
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
});

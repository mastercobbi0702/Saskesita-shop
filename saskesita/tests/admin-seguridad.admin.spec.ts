import { test, expect } from "./fixtures";

/**
 * Pruebas E2E del panel admin · Seguridad 2FA (/panel/seguridad/2fa), con
 * sesión de administradora (proyecto `admin`, sesión de `auth.setup.ts`).
 *
 * ⚠️ REGLA DE ORO: NO MUTAR nada. NO se hace clic en "Activar verificación en
 * dos pasos": eso llamaría a `supabase.auth.mfa.enroll` y dejaría un factor
 * TOTP (aunque sin verificar) colgado en la cuenta de la administradora.
 * Solo se verifica que la pantalla inicial del configurador renderice bien.
 */

test("Panel · Seguridad 2FA · la página carga (no 500)", async ({ page }) => {
  const resp = await page.goto("/panel/seguridad/2fa");
  expect(resp?.status()).toBeLessThan(400);
});

test.describe("Panel · Seguridad 2FA (/panel/seguridad/2fa)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/seguridad/2fa");
  });

  test("muestra el encabezado 'Verificación en dos pasos' y su explicación", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", {
        name: "Verificación en dos pasos",
        level: 1,
      }),
    ).toBeVisible();
    await expect(
      page.getByText(/Protege tu cuenta de administradora/),
    ).toBeVisible();
    // El paso inicial sugiere apps autenticadoras concretas.
    await expect(page.getByText(/Google Authenticator/)).toBeVisible();
  });

  test("muestra el botón 'Activar verificación en dos pasos' habilitado (sin hacer clic)", async ({
    page,
  }) => {
    // NO se hace clic: enrolaría un factor TOTP en la cuenta (mutación).
    await expect(
      page.getByRole("button", {
        name: "Activar verificación en dos pasos",
      }),
    ).toBeEnabled();
  });

  test("arranca en el paso inicial: sin errores, sin QR y sin campo de código", async ({
    page,
  }) => {
    // Nada de la fase de enrolamiento debe estar presente al cargar.
    // Solo alertas del formulario: Next inyecta un role=alert propio (route announcer).
    await expect(page.locator('p[role="alert"]')).toHaveCount(0);
    await expect(
      page.getByRole("img", {
        name: "Código QR para la verificación en dos pasos",
      }),
    ).toHaveCount(0);
    await expect(page.getByPlaceholder("000000")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Verificar y activar" }),
    ).toHaveCount(0);
  });

  test("la página vive dentro del shell del panel (navegación lateral presente)", async ({
    page,
  }) => {
    // `requiereRol` dejó pasar a la administradora y el layout del panel
    // renderiza su navegación; Seguridad ya tiene su enlace en «Ajustes».
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole("link", { name: "Hoy", exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Seguridad", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
});

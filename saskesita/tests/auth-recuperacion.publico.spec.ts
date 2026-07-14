import { test, expect } from "./fixtures";

/**
 * Flujo de recuperación de contraseña, sin sesión:
 *  - `/recuperar`: solicitar el enlace (validación nativa + respuesta genérica
 *    anti-enumeración `?enviado=1`).
 *  - `/restablecer`: definir la nueva contraseña. La página se renderiza sin
 *    sesión, pero la Server Action `actualizarContrasena` exige una sesión (la
 *    crea el enlace del correo al pasar por `/auth/callback`); sin ella
 *    responde "Abre el enlace desde tu correo para restablecer.".
 *  - `/revisa-tu-correo`: aviso tras un registro que requiere confirmación.
 *
 * IMPORTANTE: NO se envían correos de recuperación a cuentas existentes. El
 * único envío usa un correo con MARCA única e INEXISTENTE
 * (`qa+recuperar-<timestamp>@saskesita.test`), por lo que Supabase no manda
 * nada y solo se ejercita la respuesta genérica.
 */

test.describe("Recuperar contraseña (/recuperar)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/recuperar");
  });

  test("carga con su título, el campo Correo y el enlace de regreso", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Recuperar contraseña" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Correo" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Enviar enlace" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Volver a iniciar sesión" }),
    ).toHaveAttribute("href", "/login");
  });

  test("enviar vacío queda bloqueado por la validación nativa", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Enviar enlace" }).click();

    const correo = page.getByRole("textbox", { name: "Correo" });
    const validez = await correo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      requerido: (el as HTMLInputElement).required,
    }));
    expect(validez.requerido).toBe(true);
    expect(validez.valido).toBe(false);
    // No se llegó a la respuesta genérica.
    await expect(page).not.toHaveURL(/enviado=1/);
  });

  test("un correo malformado no pasa la validación nativa", async ({
    page,
  }) => {
    const correo = page.getByRole("textbox", { name: "Correo" });
    await correo.fill("sin-arroba");
    await page.getByRole("button", { name: "Enviar enlace" }).click();

    const valido = await correo.evaluate(
      (el) => (el as HTMLInputElement).validity.valid,
    );
    expect(valido).toBe(false);
    await expect(page).not.toHaveURL(/enviado=1/);
  });

  test("con un correo inexistente responde genérico (anti-enumeración)", async ({
    page,
  }) => {
    // Correo con marca única que NO existe: no se envía ningún correo real.
    await page
      .getByRole("textbox", { name: "Correo" })
      .fill(`qa+recuperar-${Date.now()}@saskesita.test`);
    await page.getByRole("button", { name: "Enviar enlace" }).click();

    // Respuesta SIEMPRE genérica: nunca revela si el correo está registrado.
    await expect(page).toHaveURL(/\/recuperar\?enviado=1$/);
    await expect(page.getByRole("status")).toContainText(
      "Si el correo existe, te enviamos un enlace.",
    );
  });
});

test.describe("Nueva contraseña (/restablecer, sin sesión de recuperación)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/restablecer");
  });

  test("renderiza el formulario de nueva contraseña", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Nueva contraseña" }),
    ).toBeVisible();
    // "Contraseña" exacto para no chocar con "Confirmar contraseña".
    await expect(
      page.getByRole("textbox", { name: "Contraseña", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Confirmar contraseña" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Guardar contraseña" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Volver a iniciar sesión" }),
    ).toHaveAttribute("href", "/login");
  });

  test("contraseñas que no coinciden muestran su error", async ({ page }) => {
    // Ambas superan minLength=8, así que la validación nativa deja pasar y el
    // error lo devuelve la Server Action.
    await page
      .getByRole("textbox", { name: "Contraseña", exact: true })
      .fill("clave-qa-12345-A");
    await page
      .getByRole("textbox", { name: "Confirmar contraseña" })
      .fill("clave-qa-12345-B");
    await page.getByRole("button", { name: "Guardar contraseña" }).click();

    // p[role=alert] del formulario: el announcer de rutas de Next tambien expone role=alert.
    await expect(page.locator('p[role="alert"]')).toHaveText(
      "Las contraseñas no coinciden.",
    );
    await expect(page).toHaveURL(/\/restablecer$/);
  });

  test("sin sesión de recuperación pide abrir el enlace del correo", async ({
    page,
  }) => {
    // Contraseñas válidas y coincidentes, pero SIN la sesión que crea el enlace
    // del correo: la acción responde su error y no cambia nada.
    await page
      .getByRole("textbox", { name: "Contraseña", exact: true })
      .fill("clave-qa-12345-igual");
    await page
      .getByRole("textbox", { name: "Confirmar contraseña" })
      .fill("clave-qa-12345-igual");
    await page.getByRole("button", { name: "Guardar contraseña" }).click();

    // p[role=alert] del formulario: el announcer de rutas de Next tambien expone role=alert.
    await expect(page.locator('p[role="alert"]')).toHaveText(
      "Abre el enlace desde tu correo para restablecer.",
    );
    // No redirige al login con `?reset=ok` (eso solo pasa en éxito).
    await expect(page).toHaveURL(/\/restablecer$/);
  });
});

test.describe("Aviso de confirmación (/revisa-tu-correo)", () => {
  test("renderiza su mensaje y el enlace al login", async ({ page }) => {
    await page.goto("/revisa-tu-correo");

    await expect(
      page.getByRole("heading", { name: "Revisa tu correo" }),
    ).toBeVisible();
    await expect(page.getByRole("status")).toContainText(
      "Te enviamos un enlace de confirmación a tu correo.",
    );
    await expect(
      page.getByRole("link", { name: "Inicia sesión" }),
    ).toHaveAttribute("href", "/login");
  });
});

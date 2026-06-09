import { test, expect } from "@playwright/test";

/**
 * Páginas de autenticación (`/login` y `/registro`): SÓLO UI y validación.
 *
 * IMPORTANTE: estas pruebas NO crean cuentas ni inician sesión. Se limitan a
 * comprobar que existen los campos, el botón, el enlace cruzado y que enviar
 * el formulario vacío NO navega (la validación nativa de HTML lo impide y
 * marca el campo requerido como inválido).
 */

test.describe("Login (/login)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
  });

  test("carga con su título y los campos Correo y Contraseña", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Correo" }),
    ).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Contraseña" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Iniciar sesión" }),
    ).toBeVisible();
  });

  test("el enlace cruzado lleva a /registro", async ({ page }) => {
    const enlace = page.getByRole("link", { name: "Regístrate" });
    await expect(enlace).toHaveAttribute("href", "/registro");
    await enlace.click();
    await expect(page).toHaveURL(/\/registro$/);
    await expect(
      page.getByRole("heading", { name: "Crear cuenta" }),
    ).toBeVisible();
  });

  test("enviar vacío NO navega y marca el campo Correo como inválido", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Iniciar sesión" }).click();

    // La validación nativa impide el envío: seguimos en /login.
    await expect(page).toHaveURL(/\/login/);

    // El campo Correo (requerido) queda en estado inválido con mensaje nativo.
    const correo = page.getByRole("textbox", { name: "Correo" });
    const validez = await correo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      requerido: (el as HTMLInputElement).required,
      mensaje: (el as HTMLInputElement).validationMessage,
    }));
    expect(validez.requerido).toBe(true);
    expect(validez.valido).toBe(false);
    expect(validez.mensaje.length).toBeGreaterThan(0);
  });

  test("faltando la contraseña tampoco navega", async ({ page }) => {
    await page
      .getByRole("textbox", { name: "Correo" })
      .fill("persona@ejemplo.com");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();

    await expect(page).toHaveURL(/\/login/);
    const pass = page.getByRole("textbox", { name: "Contraseña" });
    const valido = await pass.evaluate(
      (el) => (el as HTMLInputElement).validity.valid,
    );
    expect(valido).toBe(false);
  });
});

test.describe("Registro (/registro)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/registro");
  });

  test("carga con su título y los campos Nombre, Correo y Contraseña", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Crear cuenta" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Nombre" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Correo" })).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: "Contraseña" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Crear cuenta" }),
    ).toBeVisible();
  });

  test("el enlace cruzado lleva a /login", async ({ page }) => {
    const enlace = page.getByRole("link", { name: "Inicia sesión" });
    await expect(enlace).toHaveAttribute("href", "/login");
    await enlace.click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(
      page.getByRole("heading", { name: "Iniciar sesión" }),
    ).toBeVisible();
  });

  test("enviar vacío NO navega y marca el campo Correo como inválido", async ({
    page,
  }) => {
    await page.getByRole("button", { name: "Crear cuenta" }).click();

    await expect(page).toHaveURL(/\/registro/);
    const correo = page.getByRole("textbox", { name: "Correo" });
    const validez = await correo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      requerido: (el as HTMLInputElement).required,
    }));
    expect(validez.requerido).toBe(true);
    expect(validez.valido).toBe(false);
  });

  test("una contraseña demasiado corta queda inválida (minLength=8)", async ({
    page,
  }) => {
    await page
      .getByRole("textbox", { name: "Correo" })
      .fill("persona@ejemplo.com");
    await page.getByRole("textbox", { name: "Contraseña" }).fill("123");
    await page.getByRole("button", { name: "Crear cuenta" }).click();

    // No navega: la regla minLength bloquea el envío.
    await expect(page).toHaveURL(/\/registro/);
    const pass = page.getByRole("textbox", { name: "Contraseña" });
    const valido = await pass.evaluate(
      (el) => (el as HTMLInputElement).validity.valid,
    );
    expect(valido).toBe(false);
  });
});

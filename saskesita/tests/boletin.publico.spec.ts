import { test, expect } from "./fixtures";

/**
 * Boletín (newsletter) del pie del sitio (`FormularioBoletin` en el footer).
 *
 * El alta real la hace la Server Action `suscribirBoletinAction` → RPC
 * `suscribir_boletin` en la Supabase LOCAL (escribe en la BD). Para no chocar
 * con corridas previas, cada alta usa un correo con MARCA única
 * (`qa+boletin-<timestamp>@saskesita.test`); no requiere limpieza.
 *
 * Validaciones en dos capas (ambas se prueban):
 *  - Nativa del navegador: `type="email" required` (vacío o malformado).
 *  - Del servidor: regex `usuario@dominio.tld` — un correo tipo `a@b` pasa la
 *    nativa pero el servidor lo rechaza con "Escribe un correo válido.".
 */

test.describe("Boletín del pie de página", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("el formulario está en el pie con su campo de correo y botón", async ({
    page,
  }) => {
    const pie = page.getByRole("contentinfo");

    await expect(
      pie.getByRole("textbox", { name: "Tu correo para el boletín" }),
    ).toBeVisible();

    const boton = pie.getByRole("button", { name: "Suscribirme" });
    await expect(boton).toBeVisible();
    await expect(boton).toBeEnabled();
  });

  test("un correo válido se suscribe y muestra el agradecimiento", async ({
    page,
  }) => {
    const pie = page.getByRole("contentinfo");
    // Marca única por corrida (y por reintento) para no chocar con altas previas.
    const correo = `qa+boletin-${Date.now()}@saskesita.test`;

    await pie
      .getByRole("textbox", { name: "Tu correo para el boletín" })
      .fill(correo);
    await pie.getByRole("button", { name: "Suscribirme" }).click();

    // El formulario se reemplaza por el mensaje de éxito (role="status").
    await expect(
      pie.getByText("¡Gracias! Te avisaremos de novedades, preventas y ofertas."),
    ).toBeVisible();
    await expect(
      pie.getByRole("textbox", { name: "Tu correo para el boletín" }),
    ).toHaveCount(0);
  });

  test("un correo sin TLD pasa la validación nativa pero el servidor lo rechaza", async ({
    page,
  }) => {
    const pie = page.getByRole("contentinfo");

    // `qa-boletin@invalido` es válido para `type="email"` (el navegador acepta
    // dominios sin punto) pero NO para la regex del servidor.
    await pie
      .getByRole("textbox", { name: "Tu correo para el boletín" })
      .fill("qa-boletin@invalido");
    await pie.getByRole("button", { name: "Suscribirme" }).click();

    await expect(pie.getByRole("alert")).toHaveText("Escribe un correo válido.");
    // No se muestra el mensaje de éxito.
    await expect(pie.getByText(/¡Gracias!/)).toHaveCount(0);
  });

  test("un correo malformado no pasa la validación nativa del navegador", async ({
    page,
  }) => {
    const pie = page.getByRole("contentinfo");
    const campo = pie.getByRole("textbox", {
      name: "Tu correo para el boletín",
    });

    await campo.fill("sin-arroba");
    await pie.getByRole("button", { name: "Suscribirme" }).click();

    // La validación nativa (typeMismatch) bloquea el envío.
    const validez = await campo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      malformado: (el as HTMLInputElement).validity.typeMismatch,
    }));
    expect(validez.valido).toBe(false);
    expect(validez.malformado).toBe(true);
    await expect(pie.getByText(/¡Gracias!/)).toHaveCount(0);
  });

  test("enviar vacío queda bloqueado por el campo requerido", async ({
    page,
  }) => {
    const pie = page.getByRole("contentinfo");
    const campo = pie.getByRole("textbox", {
      name: "Tu correo para el boletín",
    });

    await pie.getByRole("button", { name: "Suscribirme" }).click();

    // `required` impide el envío: el campo queda con valueMissing.
    const validez = await campo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      faltante: (el as HTMLInputElement).validity.valueMissing,
    }));
    expect(validez.valido).toBe(false);
    expect(validez.faltante).toBe(true);
    await expect(pie.getByText(/¡Gracias!/)).toHaveCount(0);
  });
});

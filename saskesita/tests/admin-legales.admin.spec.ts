import { test, expect } from "./fixtures";

/**
 * Pruebas E2E de la página de Legales del panel (`/panel/legales`) con sesión
 * de administradora (proyecto `admin`, reutiliza la sesión de `auth.setup.ts`).
 *
 * SOLO LECTURA: verifica la estructura (los 3 editores con su textarea, el
 * contador de caracteres y su botón de guardar) sin guardar nada. El flujo que
 * SÍ muta (guardar → página pública → limpiar) vive en
 * `legales-editables.dinero.spec.ts`.
 */

const DOCUMENTOS = [
  { titulo: "Términos y Condiciones", ruta: "/legal/terminos" },
  { titulo: "Aviso de Privacidad", ruta: "/legal/aviso-privacidad" },
  { titulo: "Devoluciones y Garantía", ruta: "/legal/devoluciones" },
];

test.describe("Panel · Legales (/panel/legales)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/legales");
  });

  test("muestra el encabezado de la sección", async ({ page }) => {
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: "Textos legales" }),
    ).toBeVisible();
    await expect(main.getByText(/texto oficial/).first()).toBeVisible();
  });

  test("muestra un editor por documento con su textarea etiquetado", async ({
    page,
  }) => {
    const main = page.getByRole("main");

    for (const { titulo } of DOCUMENTOS) {
      await expect(
        main.getByRole("heading", { level: 2, name: titulo }),
      ).toBeVisible();
      // Cada textarea tiene un label propio ("Contenido de <documento>").
      await expect(main.getByLabel(`Contenido de ${titulo}`)).toBeVisible();
    }
  });

  test("cada editor enlaza a su página pública", async ({ page }) => {
    const main = page.getByRole("main");

    for (const { ruta } of DOCUMENTOS) {
      await expect(main.getByRole("link", { name: ruta })).toHaveAttribute(
        "href",
        ruta,
      );
    }
  });

  test("cada editor tiene contador de caracteres y botón de guardar", async ({
    page,
  }) => {
    const main = page.getByRole("main");

    // Un botón "Guardar documento" por editor.
    await expect(
      main.getByRole("button", { name: "Guardar documento" }),
    ).toHaveCount(DOCUMENTOS.length);

    // Contador "n / 50,000 caracteres" por editor (el máximo permitido).
    await expect(main.getByText(/\/ 50,000 caracteres/)).toHaveCount(
      DOCUMENTOS.length,
    );
  });

  test("el contador refleja lo tecleado sin guardar nada", async ({ page }) => {
    const editor = page
      .getByRole("main")
      .getByLabel("Contenido de Términos y Condiciones");

    await editor.fill("Hola");
    // La sección del editor de Términos muestra "4 / 50,000".
    await expect(
      page.getByText(/^4 \/ 50,000 caracteres$/).first(),
    ).toBeVisible();
    // NO se guarda: la prueba es no-mutante (no se pulsa "Guardar documento").
  });

  test('el sidebar del panel incluye el enlace "Textos legales"', async ({ page }) => {
    await expect(
      page
        .getByRole("complementary")
        .getByRole("link", { name: "Textos legales", exact: true }),
    ).toHaveAttribute("href", "/panel/legales");
  });
});

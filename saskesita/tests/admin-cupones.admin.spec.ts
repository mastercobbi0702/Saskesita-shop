import { test, expect } from "./fixtures";

/**
 * Pruebas E2E del panel admin · Cupones (/panel/cupones), con sesión de
 * administradora (proyecto `admin`, sesión de `auth.setup.ts`).
 *
 * ⚠️ REGLA DE ORO: NO MUTAR la base de datos. No se crean, editan ni borran
 * cupones. Solo se verifica estructura, estado local del formulario (tipo de
 * descuento, mayúsculas del código) y la validación de "código vacío", que es
 * 100% de cliente: retorna ANTES de llamar a la Server Action.
 *
 * La tabla `cupones` no trae semilla, así que el listado puede estar vacío
 * ("Aún no hay cupones.") o con filas si otra corrida creó alguno: las
 * aserciones del listado cubren ambos escenarios.
 */

test.describe("Panel · Cupones (/panel/cupones)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/cupones");
  });

  test("muestra el encabezado 'Cupones' con su subtítulo", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Cupones", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Códigos de descuento para el checkout (no aplican a preventas)",
      ),
    ).toBeVisible();
  });

  test("el enlace 'Cupones' del menú lateral queda marcado como activo", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await expect(
      nav.getByRole("link", { name: "Cupones", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("el formulario 'Nuevo cupón' muestra todos sus campos", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Nuevo cupón" }),
    ).toBeVisible();

    // Campos etiquetados (label → input/select).
    await expect(page.getByLabel("Código", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Tipo de descuento")).toBeVisible();
    await expect(page.getByLabel("Valor (%)")).toBeVisible();
    await expect(
      page.getByLabel("Compra mínima ($, opcional)"),
    ).toBeVisible();
    await expect(page.getByLabel("Límite de usos (opcional)")).toBeVisible();
    await expect(page.getByLabel("Vence el (opcional)")).toBeVisible();

    // Botón de alta presente y habilitado (NO se hace clic aquí).
    await expect(
      page.getByRole("button", { name: "Crear cupón" }),
    ).toBeEnabled();
  });

  test("el selector de tipo tiene Porcentaje/Monto y cambia la etiqueta del valor", async ({
    page,
  }) => {
    const tipo = page.getByLabel("Tipo de descuento");
    await expect(
      tipo.getByRole("option", { name: "Porcentaje (%)" }),
    ).toHaveCount(1);
    await expect(
      tipo.getByRole("option", { name: "Monto fijo ($)" }),
    ).toHaveCount(1);

    // Cambiar a monto fijo re-etiqueta el campo de valor (estado local, no muta).
    await tipo.selectOption("monto");
    await expect(page.getByLabel("Valor ($)")).toBeVisible();

    // Y de regreso a porcentaje.
    await tipo.selectOption("porcentaje");
    await expect(page.getByLabel("Valor (%)")).toBeVisible();
  });

  test("el campo Código convierte a mayúsculas lo tecleado (estado local)", async ({
    page,
  }) => {
    const codigo = page.getByLabel("Código", { exact: true });
    await codigo.fill("kawaii10");
    await expect(codigo).toHaveValue("KAWAII10");
  });

  test("el checkbox 'Cupón activo' viene marcado por defecto", async ({
    page,
  }) => {
    await expect(
      page.getByRole("checkbox", { name: /Cupón activo/ }),
    ).toBeChecked();
  });

  test("guardar con código vacío muestra error y NO crea nada", async ({
    page,
  }) => {
    // El código queda vacío; la validación de cliente corta antes de llamar
    // a la Server Action, así que no se muta la base de datos.
    await page.getByLabel("Código", { exact: true }).fill("");
    await page.getByRole("button", { name: "Crear cupón" }).click();

    await expect(
      page.getByText("El código del cupón es obligatorio."),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/panel/cupones");
  });

  test("el listado muestra la tabla con sus columnas o el estado vacío", async ({
    page,
  }) => {
    // La sección de listado lleva el contador en el título: "Cupones (N)".
    const seccion = page.locator("section").filter({
      has: page.getByRole("heading", { name: /^Cupones \(\d+\)$/ }),
    });
    await expect(
      seccion.getByRole("heading", { name: /^Cupones \(\d+\)$/ }),
    ).toBeVisible();

    const vacio = seccion.getByText("Aún no hay cupones.");
    if ((await vacio.count()) > 0) {
      // Sin cupones: solo el estado vacío, sin tabla.
      await expect(vacio).toBeVisible();
      await expect(seccion.getByRole("table")).toHaveCount(0);
    } else {
      // Con cupones: tabla con las 6 columnas y al menos una fila con su
      // insignia de estado y botones Editar/Borrar habilitados (sin clic).
      const tabla = seccion.getByRole("table");
      for (const col of [
        "Código",
        "Descuento",
        "Mínimo",
        "Usos",
        "Vence",
        "Estado",
      ]) {
        await expect(
          tabla.getByRole("columnheader", { name: col, exact: true }),
        ).toBeVisible();
      }

      const filas = tabla.locator("tbody tr");
      const n = await filas.count();
      expect(n).toBeGreaterThanOrEqual(1);
      for (let i = 0; i < n; i++) {
        await expect(
          filas.nth(i).getByText(/^(Activo|Inactivo)$/),
        ).toBeVisible();
        await expect(
          filas.nth(i).getByRole("button", { name: "Editar", exact: true }),
        ).toBeEnabled();
        await expect(
          filas.nth(i).getByRole("button", { name: "Borrar", exact: true }),
        ).toBeEnabled();
      }
    }
  });
});

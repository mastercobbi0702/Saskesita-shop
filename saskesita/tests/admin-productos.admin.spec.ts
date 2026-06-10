import { test, expect } from "@playwright/test";

/**
 * Pruebas E2E de Productos del panel con sesión de administradora:
 *  - `/panel/productos`        → listado, alta y edición por fila.
 *  - `/panel/productos/nuevo`  → formulario de alta.
 *
 * Corren en el proyecto `admin` (reutiliza la sesión de `auth.setup.ts`).
 *
 * REGLA DE ORO: NO MUTAR la base de datos. No se crean ni guardan productos.
 * Solo se verifica estructura, navegación, manejo de filas de variante (estado
 * local del formulario) y la validación de "Nombre vacío" (que no crea nada).
 */

test.describe("Panel · Productos (/panel/productos)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/productos");
  });

  test("la tabla lista al menos un producto", async ({ page }) => {
    const tabla = page.getByRole("table");
    await expect(tabla).toBeVisible();
    // Encabezados esperados de la tabla de catálogo.
    await expect(
      tabla.getByRole("columnheader", { name: "Producto" }),
    ).toBeVisible();
    await expect(
      tabla.getByRole("columnheader", { name: "Estado" }),
    ).toBeVisible();

    // Al menos una fila de datos (filas del tbody, no el encabezado).
    const filas = tabla.locator("tbody tr");
    expect(await filas.count()).toBeGreaterThanOrEqual(1);
  });

  test("el botón 'Nuevo producto' enlaza a /panel/productos/nuevo", async ({
    page,
  }) => {
    await expect(
      page.getByRole("link", { name: /Nuevo producto/ }),
    ).toHaveAttribute("href", "/panel/productos/nuevo");
  });

  test("'Nuevo producto' navega a la página de alta", async ({ page }) => {
    await page.getByRole("link", { name: /Nuevo producto/ }).click();
    await page.waitForURL("**/panel/productos/nuevo");
    await expect(
      page.getByRole("heading", { level: 1, name: "Nuevo producto" }),
    ).toBeVisible();
  });

  test("cada fila tiene un enlace 'Editar' hacia /panel/productos/[id]/editar", async ({
    page,
  }) => {
    const enlacesEditar = page.getByRole("link", { name: "Editar" });
    const total = await enlacesEditar.count();
    expect(total).toBeGreaterThanOrEqual(1);

    // El primer enlace "Editar" apunta a una ruta de edición válida.
    const href = await enlacesEditar.first().getAttribute("href");
    expect(href).toMatch(/^\/panel\/productos\/.+\/editar$/);
  });

  test("'Editar' navega a la página de edición del producto", async ({
    page,
  }) => {
    const primerEditar = page.getByRole("link", { name: "Editar" }).first();
    const href = await primerEditar.getAttribute("href");
    await primerEditar.click();
    await page.waitForURL("**/editar");
    expect(new URL(page.url()).pathname).toBe(href);
  });
});

test.describe("Panel · Nuevo producto (/panel/productos/nuevo)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/productos/nuevo");
  });

  test("muestra los campos básicos del formulario", async ({ page }) => {
    // Nombre y Slug (inputs de texto).
    await expect(page.getByLabel("Nombre del producto")).toBeVisible();
    await expect(page.getByLabel("Slug (URL)")).toBeVisible();

    // Categoría: selector con opciones reales (incluye "Sin categoría" + ≥1 real).
    const categoria = page.getByLabel("Categoría");
    await expect(categoria).toBeVisible();
    const opciones = categoria.locator("option");
    expect(await opciones.count()).toBeGreaterThanOrEqual(2);

    // Precio base, Estado y Descripción.
    await expect(page.getByLabel("Precio base")).toBeVisible();
    await expect(page.getByLabel("Estado")).toBeVisible();
    await expect(page.getByLabel("Descripción")).toBeVisible();
  });

  test("el selector de Estado tiene las opciones Borrador/Activo/Inactivo", async ({
    page,
  }) => {
    const estado = page.getByLabel("Estado");
    // Texto exacto: "Activo" no debe colisionar con "Inactivo".
    await expect(
      estado.getByRole("option", { name: "Borrador", exact: true }),
    ).toHaveCount(1);
    await expect(
      estado.getByRole("option", { name: "Activo", exact: true }),
    ).toHaveCount(1);
    await expect(
      estado.getByRole("option", { name: "Inactivo", exact: true }),
    ).toHaveCount(1);
  });

  test("muestra la sección 'Imágenes del producto' con botón '+ Imagen'", async ({
    page,
  }) => {
    await expect(page.getByText("Imágenes del producto")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /\+ Imagen/ }),
    ).toBeVisible();
  });

  test("muestra el checkbox de Preventa", async ({ page }) => {
    const checkbox = page.getByRole("checkbox");
    await expect(checkbox).toBeVisible();
    await expect(checkbox).not.toBeChecked();

    // Activar el checkbox revela los campos de preventa (estado local, no muta).
    await checkbox.check();
    await expect(checkbox).toBeChecked();
    await expect(page.getByLabel("% de anticipo")).toBeVisible();
    await expect(page.getByLabel("Fecha estimada de llegada")).toBeVisible();
  });

  test("muestra la tabla de variantes con sus columnas y '+ Agregar variante'", async ({
    page,
  }) => {
    const seccionVariantes = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) });
    const tabla = seccionVariantes.getByRole("table");
    await expect(tabla).toBeVisible();

    for (const col of ["Talla", "Color", "SKU", "Stock"]) {
      await expect(
        tabla.getByRole("columnheader", { name: col, exact: true }),
      ).toBeVisible();
    }
    await expect(
      tabla.getByRole("columnheader", { name: /Precio/ }),
    ).toBeVisible();

    await expect(
      page.getByRole("button", { name: "+ Agregar variante" }),
    ).toBeVisible();
  });

  test("agregar y quitar una fila de variante funciona (estado local del form)", async ({
    page,
  }) => {
    const seccionVariantes = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) });
    const filas = seccionVariantes.locator("tbody tr");

    // Arranca con una sola fila.
    await expect(filas).toHaveCount(1);

    // Agregar dos filas.
    const agregar = page.getByRole("button", { name: "+ Agregar variante" });
    await agregar.click();
    await expect(filas).toHaveCount(2);
    await agregar.click();
    await expect(filas).toHaveCount(3);

    // Quitar una fila con su botón "Quitar variante".
    await seccionVariantes
      .getByRole("button", { name: "Quitar variante" })
      .first()
      .click();
    await expect(filas).toHaveCount(2);
  });

  test("muestra los botones 'Cancelar' y 'Crear producto'", async ({
    page,
  }) => {
    await expect(
      page.getByRole("button", { name: "Cancelar" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Crear producto" }),
    ).toBeVisible();
  });

  test("enviar con Nombre vacío muestra error y NO crea el producto", async ({
    page,
  }) => {
    // Nos aseguramos de que el nombre esté vacío y enviamos.
    await page.getByLabel("Nombre del producto").fill("");
    await page.getByRole("button", { name: "Crear producto" }).click();

    // Aparece el mensaje de validación de cliente y seguimos en /nuevo.
    await expect(
      page.getByText("El nombre del producto es obligatorio."),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/panel/productos/nuevo");
  });
});

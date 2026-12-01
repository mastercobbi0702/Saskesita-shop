import { test, expect } from "./fixtures";

/**
 * Pruebas E2E del panel admin · Pedidos (con sesión de administradora).
 *
 * Corren en el proyecto `admin` (ver playwright.config.ts), que reutiliza la
 * sesión guardada por `auth.setup.ts`. NO hay que loguearse: `page.goto("/panel/...")`
 * ya entra autenticado.
 *
 * ⚠️ Base de datos REAL con datos semilla (~5 pedidos). Estas pruebas SOLO
 * navegan y verifican estructura/presencia. NO mutan datos: no cambian el estado
 * de ningún pedido ni guardan guías de envío. Los botones de acción se verifican
 * presentes y habilitados, pero NO se hace clic en ellos.
 */

test.describe("Panel · Pedidos · Lista (/panel/pedidos)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/pedidos");
  });

  test("muestra el encabezado 'Pedidos'", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Pedidos", level: 1 }),
    ).toBeVisible();
  });

  test("la tabla muestra al menos un pedido con las 6 columnas", async ({
    page,
  }) => {
    // Cabeceras de columna esperadas.
    for (const col of [
      "Pedido",
      "Cliente",
      "Fecha",
      "Método",
      "Total",
      "Estado",
    ]) {
      await expect(
        page.getByRole("columnheader", { name: col, exact: true }),
      ).toBeVisible();
    }

    // Al menos una fila de datos (las filas <tbody> tienen un enlace "Ver").
    const filas = page.getByRole("row").filter({
      has: page.getByRole("link", { name: "Ver" }),
    });
    expect(await filas.count()).toBeGreaterThanOrEqual(1);
  });

  test("cada fila tiene un enlace 'Ver' que apunta al detalle del pedido", async ({
    page,
  }) => {
    const enlacesVer = page
      .getByRole("main")
      .getByRole("link", { name: "Ver" });
    // Espera a que la tabla termine de renderizar (streaming) antes de contar.
    await expect(enlacesVer.first()).toBeVisible();
    const total = await enlacesVer.count();
    expect(total).toBeGreaterThanOrEqual(1);

    // El primer "Ver" apunta a /panel/pedidos/<id>.
    await expect(enlacesVer.first()).toHaveAttribute(
      "href",
      /\/panel\/pedidos\/[^/]+$/,
    );
  });

  test("los chips de filtro por estado existen", async ({ page }) => {
    const nav = page.getByRole("navigation");
    for (const etiqueta of [
      "Todos",
      "Por validar",
      "Pagado",
      "Preventa",
      "En preparación",
      "Enviado",
      "Entregado",
      "Cancelado",
    ]) {
      await expect(
        nav.getByRole("link", { name: etiqueta, exact: true }),
      ).toBeVisible();
    }
  });

  test("el chip 'Pagado' cambia la URL a ?estado=pagado y filtra", async ({
    page,
  }) => {
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Pagado", exact: true })
      .click();

    await expect(page).toHaveURL(/\/panel\/pedidos\?estado=pagado$/);

    // El subtítulo refleja el filtro aplicado.
    await expect(page.getByText(/pedido\(s\) con este estado/)).toBeVisible();

    // Si hay filas tras filtrar, todas muestran la insignia "Pagado".
    const filas = page.getByRole("row").filter({
      has: page.getByRole("link", { name: "Ver" }),
    });
    const n = await filas.count();
    for (let i = 0; i < n; i++) {
      await expect(
        filas.nth(i).getByText("Pagado", { exact: true }),
      ).toBeVisible();
    }
  });

  test("el chip 'Por validar' cambia la URL a ?estado=por_validar", async ({
    page,
  }) => {
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Por validar", exact: true })
      .click();

    await expect(page).toHaveURL(/\/panel\/pedidos\?estado=por_validar$/);
  });
});

test.describe("Panel · Pedidos · Detalle (/panel/pedidos/[id])", () => {
  // Entra al primer pedido tomando el primer enlace "Ver" de la lista.
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/pedidos");
    await page.getByRole("link", { name: "Ver" }).first().click();
    await expect(page).toHaveURL(/\/panel\/pedidos\/[^/]+$/);
  });

  test("muestra el encabezado 'Pedido #…' y su insignia de estado", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: /^Pedido #/, level: 1 }),
    ).toBeVisible();
    // Migaja de pan con enlace de regreso a la lista (en el <header> de la
    // página, no en el sidebar de navegación que también enlaza "Pedidos").
    await expect(
      page
        .locator("header")
        .getByRole("link", { name: "Pedidos", exact: true }),
    ).toHaveAttribute("href", "/panel/pedidos");
  });

  test("muestra la sección de artículos con al menos un producto", async ({
    page,
  }) => {
    const articulos = page.getByRole("heading", {
      name: "Artículos del pedido",
    });
    await expect(articulos).toBeVisible();

    // El contador "N producto(s)" aparece junto al título.
    const seccion = page.locator("section").filter({ has: articulos });
    await expect(seccion.getByText(/producto\(s\)/)).toBeVisible();
    // Al menos un ítem en la lista de artículos.
    expect(await seccion.locator("ul > li").count()).toBeGreaterThanOrEqual(1);
  });

  test("muestra los totales (Subtotal, Envío, Total)", async ({ page }) => {
    // Acotado a la sección de artículos para no chocar con el enlace "Envíos"
    // ni con otros "Total" del layout (sidebar / otras secciones).
    const seccion = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Artículos del pedido" }),
    });
    await expect(seccion.getByText("Subtotal", { exact: true })).toBeVisible();
    await expect(seccion.getByText(/^Envío/)).toBeVisible();
    await expect(seccion.getByText("Total", { exact: true })).toBeVisible();
  });

  test("muestra la dirección de envío", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Dirección de envío" }),
    ).toBeVisible();
  });

  test("muestra las secciones de Pagos y Cliente", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Pagos", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Cliente", exact: true }),
    ).toBeVisible();
    // Datos de cliente: etiquetas Correo / Teléfono / Tipo.
    await expect(page.getByText("Correo", { exact: true })).toBeVisible();
    await expect(page.getByText("Teléfono", { exact: true })).toBeVisible();
    await expect(page.getByText("Tipo", { exact: true })).toBeVisible();
  });

  test("muestra el panel de Acciones (presente, sin mutar nada)", async ({
    page,
  }) => {
    // El panel de acciones existe. Según el estado del pedido contiene botones
    // de cambio de estado y/o captura de paquetería + guía. Verificamos su
    // presencia y, si los hay, que los controles estén habilitados; NO se
    // hace clic para no mutar la base de datos.
    await expect(
      page.getByRole("heading", { name: "Acciones", exact: true }),
    ).toBeVisible();

    const acciones = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Acciones", exact: true }),
    });

    // El panel de acciones siempre muestra algo: o botones de transición /
    // captura de envío, o el aviso de "no admite más cambios" (entregado/cancelado).
    const botones = acciones.getByRole("button");
    const numBotones = await botones.count();

    if (numBotones === 0) {
      // Pedido finalizado, o en un estado de cobro (la matriz de la 0036 no
      // ofrece avances de logística): aparece el aviso correspondiente.
      await expect(
        acciones.getByText(/no\s+admite más cambios de estado|No hay avances de estado disponibles/i),
      ).toBeVisible();
    } else {
      // Hay controles de acción: deben estar habilitados (no se hace clic).
      for (let i = 0; i < numBotones; i++) {
        await expect(botones.nth(i)).toBeEnabled();
      }
    }
  });
});

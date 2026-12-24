import { test, expect } from "./fixtures";

/**
 * Pruebas E2E del panel admin · Operación (con sesión de administradora):
 * validación de pagos, envíos, clientes, reportes y configuración.
 *
 * Corren en el proyecto `admin` (ver playwright.config.ts), que reutiliza la
 * sesión guardada por `auth.setup.ts`. NO hay que loguearse.
 *
 * ⚠️ Base de datos REAL con datos semilla. Estas pruebas SOLO navegan y
 * verifican estructura/presencia. NO mutan datos: no aprueban/rechazan pagos,
 * no guardan guías ni configuración. Los botones de acción se verifican
 * presentes/habilitados, pero NO se hace clic en los que mutarían datos.
 */

// ---------------------------------------------------------------------------
// Comprobantes (/panel/validacion-pagos)
// ---------------------------------------------------------------------------

test.describe("Panel · Comprobantes (/panel/validacion-pagos)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/validacion-pagos");
  });

  test("muestra el encabezado 'Comprobantes' y sus cuatro pestañas", async ({ page }) => {
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: "Comprobantes", level: 1 }),
    ).toBeVisible();
    await expect(main.getByText(/ronda\(s\) por revisar/)).toBeVisible();
    const pestanas = main.getByRole("navigation", { name: "Pestañas de comprobantes" });
    for (const nombre of ["Por revisar", "Pagos tardíos", "Esperando pago", "Archivados"]) {
      await expect(pestanas.getByRole("link", { name: nombre, exact: true })).toBeVisible();
    }
  });

  test("muestra la bandeja: tarjetas con Aprobar/Rechazar o el estado vacío", async ({
    page,
  }) => {
    const aprobar = page.getByRole("button", { name: "✓ Aprobar" });
    const n = await aprobar.count();
    if (n === 0) {
      await expect(page.getByText(/No hay comprobantes por revisar/)).toBeVisible();
      return;
    }
    // NO se hace clic: esta suite no muta datos.
    const rechazar = page.getByRole("button", { name: "✕ Rechazar" });
    expect(await rechazar.count()).toBe(n);
    for (let i = 0; i < n; i++) {
      await expect(aprobar.nth(i)).toBeEnabled();
      await expect(rechazar.nth(i)).toBeEnabled();
    }
  });
});

// ---------------------------------------------------------------------------
// Envíos (/panel/envios)
// ---------------------------------------------------------------------------

test.describe("Panel · Envíos (/panel/envios)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/envios");
  });

  test("muestra el encabezado 'Envíos'", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Envíos", level: 1 }),
    ).toBeVisible();
  });

  test("los chips de filtro por estado existen", async ({ page }) => {
    const nav = page.getByRole("navigation");
    for (const etiqueta of [
      "Todos",
      "Pagado",
      "En preparación",
      "Enviado",
      "En reparto",
      "Esperando pago",
      "Contra entrega por cobrar",
    ]) {
      await expect(
        nav.getByRole("link", { name: etiqueta, exact: true }),
      ).toBeVisible();
    }
  });

  test("el chip 'Enviado' cambia la URL a ?estado=enviado", async ({
    page,
  }) => {
    await page
      .getByRole("navigation")
      .getByRole("link", { name: "Enviado", exact: true })
      .click();
    await expect(page).toHaveURL(/\/panel\/envios\?estado=enviado$/);
  });

  test("muestra la bandeja: tarjetas con datos o el estado vacío", async ({
    page,
  }) => {
    // Sin filtro (Todos): la bandeja muestra pedidos en envío o el estado vacío.
    const tarjetas = page.locator("article");
    const n = await tarjetas.count();

    if (n === 0) {
      await expect(
        page.getByText("No hay pedidos en esta bandeja."),
      ).toBeVisible();
    } else {
      // Cada tarjeta enlaza al detalle del pedido y muestra el total.
      await expect(
        tarjetas.first().getByRole("link", { name: /^Pedido #/ }),
      ).toBeVisible();
      await expect(tarjetas.first().getByText("Total")).toBeVisible();
      // Los controles de acción rápida están habilitados (NO se hace clic).
      const botones = tarjetas.first().getByRole("button");
      const nb = await botones.count();
      for (let i = 0; i < nb; i++) {
        await expect(botones.nth(i)).toBeEnabled();
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Clientes (/panel/clientes)
// ---------------------------------------------------------------------------

test.describe("Panel · Clientes (/panel/clientes)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/clientes");
  });

  test("muestra el encabezado 'Clientes'", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Clientes", level: 1 }),
    ).toBeVisible();
    await expect(page.getByText(/cliente\(s\) registrado\(s\)/)).toBeVisible();
  });

  test("la tabla lista clientes con sus columnas", async ({ page }) => {
    for (const col of ["Cliente", "Contacto", "Alta", "Nº de pedidos"]) {
      await expect(
        page.getByRole("columnheader", { name: col, exact: true }),
      ).toBeVisible();
    }

    // Al menos una fila de cliente en el cuerpo de la tabla.
    const filas = page.locator("tbody tr");
    expect(await filas.count()).toBeGreaterThanOrEqual(1);
  });

  test("cada fila enlaza a la ficha de la clienta", async ({ page }) => {
    // Parte 1 (0051): el nombre abre /panel/clientes/<id>; la ficha solo se lee, no se cambia nada.
    // La primera fila es la clienta más nueva, casi siempre una cuenta de prueba de otro trabajador: si
    // su limpieza la borra entre la lista y la ficha, la ficha da 404. Entonces se recorre otra vez.
    await expect(async () => {
      await page.goto("/panel/clientes");
      const enlace = page.locator("tbody tr").first().getByRole("link");
      await expect(enlace).toHaveAttribute("href", /^\/panel\/clientes\/[0-9a-f-]{36}$/);
      await enlace.click();
      await page.waitForURL(/\/panel\/clientes\/[0-9a-f-]{36}$/);
      await expect(page.getByRole("heading", { name: "Datos", level: 2 })).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByRole("heading", { name: /^Pedidos \(\d+\)$/, level: 2 })).toBeVisible();
    await expect(page.getByRole("link", { name: "← Volver a Clientes" })).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Reportes (/panel/reportes)
// ---------------------------------------------------------------------------

test.describe("Panel · Reportes (/panel/reportes)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/reportes");
  });

  test("muestra el encabezado 'Reportes'", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Reportes", level: 1 }),
    ).toBeVisible();
  });

  test("muestra los 4 bloques de reporte", async ({ page }) => {
    for (const bloque of [
      "Ventas e ingresos",
      "Productos e inventario",
      "Pedidos y envíos",
      "Clientes",
    ]) {
      await expect(
        page.getByRole("heading", { name: bloque, exact: true }),
      ).toBeVisible();
    }
  });

  test("el bloque de Ventas muestra métricas con números reales", async ({
    page,
  }) => {
    for (const metrica of [
      "Total vendido",
      "Pedidos pagados",
      "Ticket promedio",
    ]) {
      await expect(page.getByText(metrica, { exact: true })).toBeVisible();
    }
    // "Total vendido" muestra un importe en pesos ($…).
    await expect(page.getByText(/^\$[\d.,]+/).first()).toBeVisible();
  });

  test("el bloque de Productos/inventario muestra métricas reales", async ({
    page,
  }) => {
    for (const metrica of [
      "Activos",
      "Borradores",
      "Piezas en inventario",
      "Variantes con stock bajo",
    ]) {
      await expect(page.getByText(metrica, { exact: true })).toBeVisible();
    }
    // Encabezado del top de productos por unidades vendidas.
    await expect(
      page.getByRole("heading", {
        name: "Top productos por unidades vendidas",
      }),
    ).toBeVisible();
  });

  test("el bloque de Pedidos/envíos muestra métricas reales", async ({
    page,
  }) => {
    for (const metrica of [
      "Pedidos totales",
      "Pendientes por validar",
      "Enviados",
    ]) {
      await expect(page.getByText(metrica, { exact: true })).toBeVisible();
    }
    await expect(
      page.getByRole("heading", { name: "Pedidos por estado" }),
    ).toBeVisible();
  });

  test("el bloque de Clientes muestra las métricas reales", async ({
    page,
  }) => {
    await expect(
      page.getByText("Clientes registrados", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Clientes con pedidos", { exact: true }),
    ).toBeVisible();
  });
});

// ---------------------------------------------------------------------------
// Configuración (/panel/configuracion)
//
// Nota: esta página daba HTTP 500 porque el Server Component llamaba a los
// helpers `leer*` exportados desde un módulo `"use client"`. Se corrigió
// moviendo esos helpers a `_componentes/lectura-config.ts` (sin `"use client"`).
// Las pruebas de contenido quedan activas para evitar una regresión.
// ---------------------------------------------------------------------------

test("Panel · Configuración · la página carga (no 500)", async ({ page }) => {
  const resp = await page.goto("/panel/configuracion");
  expect(resp?.status()).toBeLessThan(400);
});

test.describe("Panel · Configuración (/panel/configuracion)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/configuracion");
  });

  test("muestra el encabezado 'Configuración'", async ({ page }) => {
    await expect(
      page.getByRole("heading", { name: "Configuración", level: 1 }),
    ).toBeVisible();
  });

  test("muestra los 4 formularios de configuración", async ({ page }) => {
    for (const titulo of [
      "Tarifas de envío",
      "Envío gratis",
      "Datos bancarios",
      "Contacto",
    ]) {
      await expect(
        page.getByRole("heading", { name: titulo, exact: true }),
      ).toBeVisible();
    }
  });

  test("los textos legales se editan en Legales, donde sí se publican", async ({
    page,
  }) => {
    // Antes había aquí un formulario "Textos legales" que guardaba en una clave
    // que la tienda no lee: decía "Guardado" y no publicaba nada.
    await expect(
      page.getByRole("heading", { name: "Textos legales", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /Editar textos legales/ }),
    ).toHaveAttribute("href", "/panel/legales");
  });

  test("el formulario de tarifas de envío tiene sus 3 campos", async ({
    page,
  }) => {
    const form = page.locator("form").filter({
      has: page.getByRole("heading", { name: "Tarifas de envío" }),
    });
    await expect(form.getByText("Estafeta", { exact: true })).toBeVisible();
    await expect(form.getByText("FedEx", { exact: true })).toBeVisible();
    await expect(
      form.getByText("Correos de México", { exact: true }),
    ).toBeVisible();
    // Tres inputs numéricos.
    expect(await form.locator('input[type="number"]').count()).toBe(3);
  });

  test("el formulario de datos bancarios tiene sus campos cargados", async ({
    page,
  }) => {
    const form = page.locator("form").filter({
      has: page.getByRole("heading", { name: "Datos bancarios" }),
    });
    await expect(form.getByText("Banco", { exact: true })).toBeVisible();
    await expect(
      form.getByText("Titular de la cuenta", { exact: true }),
    ).toBeVisible();
    await expect(
      form.getByText("CLABE interbancaria", { exact: true }),
    ).toBeVisible();
    expect(await form.locator("input").count()).toBeGreaterThanOrEqual(3);
  });

  test("cada formulario tiene un botón 'Guardar cambios' habilitado (sin guardar)", async ({
    page,
  }) => {
    // Hay un botón de guardar por formulario (4 en total). Se verifica que estén
    // habilitados; NO se hace clic en ninguno para no mutar la configuración.
    const guardar = page.getByRole("button", { name: "Guardar cambios" });
    const n = await guardar.count();
    expect(n).toBe(4);
    for (let i = 0; i < n; i++) {
      await expect(guardar.nth(i)).toBeEnabled();
    }
  });
});

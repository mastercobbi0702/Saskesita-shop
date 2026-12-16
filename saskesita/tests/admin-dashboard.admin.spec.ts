import { test, expect } from "./fixtures";

/**
 * Pruebas E2E del Dashboard del panel (`/panel`) con sesión de administradora.
 *
 * Corren en el proyecto `admin` (ver playwright.config.ts), que reutiliza la
 * sesión guardada por `auth.setup.ts`. NO hay que loguearse: `page.goto("/panel")`
 * ya entra autenticado como administradora.
 *
 * Estas pruebas son de SOLO LECTURA: navegan y verifican estructura. No mutan
 * datos. Las aserciones de conteo son relativas (≥ 0 / ≥ 1) para no romperse si
 * cambian los datos semilla.
 */

/** Enlaces del menú lateral visibles para una administradora (ver layout.tsx). */
const ENLACES_SIDEBAR: { etiqueta: string | RegExp; href: string }[] = [
  { etiqueta: "Dashboard", href: "/panel" },
  { etiqueta: "Inventario", href: "/panel/inventario" },
  { etiqueta: "Pedidos", href: "/panel/pedidos" },
  // Con rondas por revisar el nombre accesible es «Comprobantes, N por revisar».
  { etiqueta: /^Comprobantes(, \d+ por revisar)?$/, href: "/panel/validacion-pagos" },
  { etiqueta: "Envíos", href: "/panel/envios" },
  { etiqueta: "Reembolsos y créditos", href: "/panel/reembolsos" },
  { etiqueta: "Productos", href: "/panel/productos" },
  { etiqueta: "Preventas", href: "/panel/preventas" },
  { etiqueta: "Clientes", href: "/panel/clientes" },
  { etiqueta: "Reportes", href: "/panel/reportes" },
  { etiqueta: "Configuración", href: "/panel/configuracion" },
  { etiqueta: "Legales", href: "/panel/legales" },
];

test.describe("Panel · Dashboard (/panel)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel");
  });

  test("muestra el saludo 'Hola, …' y el subtítulo de resumen", async ({
    page,
  }) => {
    // Acotamos a `main`: en servidores lentos React deja copias OCULTAS del
    // contenido mientras revela el streaming (Suspense), y un selector global
    // chocaría con ellas (strict mode). `main` toma solo la copia visible.
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { level: 1, name: /^Hola,/ }),
    ).toBeVisible();
    await expect(
      main.getByText(/Este es el resumen de tu tienda/),
    ).toBeVisible();
  });

  test("el sidebar muestra los enlaces del panel con sus rutas", async ({
    page,
  }) => {
    const sidebar = page.getByRole("complementary");

    for (const { etiqueta, href } of ENLACES_SIDEBAR) {
      await expect(
        sidebar.getByRole("link", { name: etiqueta, exact: typeof etiqueta === "string" }),
      ).toHaveAttribute("href", href);
    }
  });

  test("cada enlace del sidebar navega a su ruta", async ({ page }) => {
    // Recorre TODO el panel en un solo test (~8 navegaciones): con la suite
    // completa en paralelo los 30s por defecto quedan cortos y daba flaky.
    test.setTimeout(90_000);
    // Rutas distintas a /panel para comprobar la navegación real.
    const navegables = ENLACES_SIDEBAR.filter((e) => e.href !== "/panel");

    for (const { etiqueta, href } of navegables) {
      await page.goto("/panel");
      const sidebar = page.getByRole("complementary");
      await sidebar.getByRole("link", { name: etiqueta, exact: typeof etiqueta === "string" }).click();
      await page.waitForURL(`**${href}`);
      expect(new URL(page.url()).pathname).toBe(href);
    }
  });

  test("las 4 tarjetas de métricas muestran números y enlazan a su sección", async ({
    page,
  }) => {
    const tarjetas: { etiqueta: string; href: string }[] = [
      { etiqueta: "Comprobantes por revisar", href: "/panel/validacion-pagos" },
      { etiqueta: "Pedidos totales", href: "/panel/pedidos" },
      { etiqueta: "Productos activos", href: "/panel/productos" },
      { etiqueta: "Variantes con stock bajo", href: "/panel/inventario" },
    ];

    for (const { etiqueta, href } of tarjetas) {
      // Cada tarjeta es un <Link> que contiene la etiqueta de la métrica.
      // Acotado a `main` para evitar las copias ocultas del streaming.
      const tarjeta = page
        .getByRole("main")
        .locator("a", { hasText: etiqueta })
        .first();
      await expect(tarjeta).toHaveAttribute("href", href);
      // Debe contener un valor numérico (la métrica).
      await expect(tarjeta).toContainText(/\d+/);
    }
  });

  test("una tarjeta de métrica navega a su sección al hacer clic", async ({
    page,
  }) => {
    await page
      .getByRole("main")
      .locator("a", { hasText: "Productos activos" })
      .click();
    await page.waitForURL("**/panel/productos");
    expect(new URL(page.url()).pathname).toBe("/panel/productos");
  });

  test("muestra la sección 'Pedidos por estado'", async ({ page }) => {
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: "Pedidos por estado" }),
    ).toBeVisible();
    // Texto de soporte con el total de piezas en inventario.
    await expect(main.getByText(/piezas en inventario en total/)).toBeVisible();
  });
});

import { test, expect } from "./fixtures";

/**
 * Pruebas E2E del panel admin · Boletín (/panel/boletin), con sesión de
 * administradora (proyecto `admin`, sesión de `auth.setup.ts`).
 *
 * La página es de SOLO LECTURA (lista de suscriptores captados desde el pie
 * de la tienda), así que no hay riesgo de mutación. La tabla `suscriptores`
 * no trae semilla: el listado puede estar vacío ("Aún no hay suscriptores…")
 * o con filas si alguna corrida previa suscribió correos. Las aserciones
 * cubren ambos escenarios y verifican que sean COHERENTES con el contador
 * del subtítulo.
 */

test.describe("Panel · Boletín (/panel/boletin)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/boletin");
  });

  test("muestra el encabezado 'Boletín' con el contador de suscriptores", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Boletín", exact: true, level: 1 }),
    ).toBeVisible();
    // Subtítulo con el conteo real: "N suscriptor(es) activo(s) de M".
    await expect(
      page.getByText(/^\d+ suscriptor\(es\) activo\(s\) de \d+$/),
    ).toBeVisible();
  });

  test("el enlace 'Boletín' del menú lateral queda marcado como activo", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await expect(
      nav.getByRole("link", { name: "Boletín", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("muestra la tabla de suscriptores con sus columnas o el estado vacío", async ({
    page,
  }) => {
    const vacio = page.getByText(/Aún no hay suscriptores/);

    if ((await vacio.count()) > 0) {
      // Estado vacío correcto: explica dónde está el formulario de alta.
      await expect(vacio).toBeVisible();
      await expect(
        page.getByText(/El formulario de suscripción está en el pie/),
      ).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    } else {
      // Con suscriptores: tabla con las 3 columnas y filas con correo + estado.
      const tabla = page.getByRole("table");
      for (const col of ["Correo", "Estado", "Fecha"]) {
        await expect(
          tabla.getByRole("columnheader", { name: col, exact: true }),
        ).toBeVisible();
      }

      const filas = tabla.locator("tbody tr");
      const n = await filas.count();
      expect(n).toBeGreaterThanOrEqual(1);
      // Cada fila muestra un correo y su insignia Activo/Baja.
      for (let i = 0; i < n; i++) {
        await expect(filas.nth(i).getByText(/@/)).toBeVisible();
        await expect(
          filas.nth(i).getByText(/^(Activo|Baja)$/),
        ).toBeVisible();
      }
    }
  });

  test("el contador del subtítulo es coherente con el contenido de la página", async ({
    page,
  }) => {
    const subtitulo = page.getByText(
      /^\d+ suscriptor\(es\) activo\(s\) de \d+$/,
    );
    const texto = await subtitulo.innerText();
    const total = Number(/de (\d+)$/.exec(texto)?.[1]);
    expect(Number.isNaN(total)).toBe(false);

    if (total === 0) {
      // 0 suscriptores → estado vacío, sin tabla.
      await expect(page.getByText(/Aún no hay suscriptores/)).toBeVisible();
      await expect(page.getByRole("table")).toHaveCount(0);
    } else {
      // N suscriptores → exactamente N filas en el cuerpo de la tabla.
      await expect(page.getByRole("table").locator("tbody tr")).toHaveCount(
        total,
      );
    }
  });
});

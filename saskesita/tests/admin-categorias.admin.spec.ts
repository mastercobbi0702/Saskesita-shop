import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { limpiarTodo } from "./helpers/siembra";

/**
 * Pruebas E2E del panel admin · Categorías (/panel/categorias), con sesión de
 * administradora (proyecto `admin`, sesión de `auth.setup.ts`).
 *
 * La primera parte NO muta la base: estructura, el listado de las 8 categorías
 * del cliente (semilla de la migración 0023), el estado local del formulario
 * (modo edición → Cancelar) y la validación de "nombre vacío", que es 100%
 * de cliente: retorna ANTES de llamar a la Server Action.
 *
 * B7 T5 (inv: Panel 8, Barrido 6): la segunda parte SÍ crea y edita una
 * categoría de la MARCA por la pantalla, la ve en el menú de la tienda y la
 * borra al final (ver su describe).
 */

/** Las 8 categorías reales del cliente sembradas en la migración 0023. */
const CATEGORIAS_CLIENTE = [
  { nombre: "Snacks japoneses", slug: "snacks", icono: "🍙" },
  { nombre: "Figuras coleccionables", slug: "figuras", icono: "🎎" },
  { nombre: "Ternurines", slug: "ternurines", icono: "🩷" },
  { nombre: "Blind Box", slug: "blind-box", icono: "🎲" },
  { nombre: "Ropa", slug: "ropa", icono: "👕" },
  { nombre: "Accesorios originales", slug: "accesorios", icono: "🎁" },
  { nombre: "Peluches", slug: "peluches", icono: "🧸" },
  { nombre: "Revistas y Mangas", slug: "mangas", icono: "📚" },
];

/** Sección del listado (la que lleva el contador "Categorías (N)"). */
function seccionListado(page: import("@playwright/test").Page) {
  return page.locator("section").filter({
    has: page.getByRole("heading", { name: /^Categorías \(\d+\)$/ }),
  });
}

test.describe("Panel · Categorías (/panel/categorias)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/categorias");
  });

  test("muestra el encabezado 'Categorías' con su subtítulo", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Categorías", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByText("Organiza el catálogo de la tienda"),
    ).toBeVisible();
  });

  test("el enlace 'Categorías' del menú lateral queda marcado como activo", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await expect(
      nav.getByRole("link", { name: "Categorías", exact: true }),
    ).toHaveAttribute("aria-current", "page");
  });

  test("el formulario 'Nueva categoría' muestra todos sus campos", async ({
    page,
  }) => {
    await expect(
      page.getByRole("heading", { name: "Nueva categoría" }),
    ).toBeVisible();

    await expect(page.getByLabel("Nombre", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Slug (URL)")).toBeVisible();
    await expect(page.getByLabel("Ícono (emoji)")).toBeVisible();
    await expect(page.getByLabel("Orden", { exact: true })).toBeVisible();

    // La categoría nueva viene activa (visible en catálogo) por defecto.
    await expect(
      page.getByRole("checkbox", { name: /Categoría activa/ }),
    ).toBeChecked();

    // Botón de alta presente y habilitado (NO se hace clic aquí).
    await expect(
      page.getByRole("button", { name: "Crear categoría" }),
    ).toBeEnabled();
  });

  test("guardar con nombre vacío muestra error y NO crea nada", async ({
    page,
  }) => {
    // El nombre queda vacío; la validación de cliente corta antes de llamar
    // a la Server Action, así que no se muta la base de datos.
    await page.getByLabel("Nombre", { exact: true }).fill("");
    await page.getByRole("button", { name: "Crear categoría" }).click();

    await expect(
      page.getByText("El nombre de la categoría es obligatorio."),
    ).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/panel/categorias");
  });

  test("la tabla del listado tiene las columnas correctas", async ({
    page,
  }) => {
    const tabla = seccionListado(page).getByRole("table");
    for (const col of [
      "Ícono",
      "Nombre",
      "Slug",
      "Orden",
      "Estado",
      "Productos",
    ]) {
      await expect(
        tabla.getByRole("columnheader", { name: col, exact: true }),
      ).toBeVisible();
    }
  });

  test("lista las 8 categorías del cliente con su ícono, slug y estado 'Activa'", async ({
    page,
  }) => {
    const tabla = seccionListado(page).getByRole("table");

    // Al menos las 8 sembradas (otras corridas podrían haber agregado más).
    expect(await tabla.locator("tbody tr").count()).toBeGreaterThanOrEqual(8);

    for (const c of CATEGORIAS_CLIENTE) {
      const fila = tabla
        .getByRole("row")
        .filter({
          has: page.getByRole("cell", { name: c.nombre, exact: true }),
        })
        .first();
      await expect(fila).toBeVisible();
      // Ícono (emoji), slug (célula monoespaciada) e insignia "Activa".
      await expect(fila.getByText(c.icono)).toBeVisible();
      await expect(fila.getByText(c.slug, { exact: true })).toBeVisible();
      await expect(fila.getByText("Activa", { exact: true })).toBeVisible();
    }
  });

  test("cada fila tiene botones Editar y Borrar habilitados (sin hacer clic en Borrar)", async ({
    page,
  }) => {
    const tabla = seccionListado(page).getByRole("table");
    const filas = tabla.locator("tbody tr");
    const n = await filas.count();
    expect(n).toBeGreaterThanOrEqual(8);

    // Un par Editar/Borrar por fila, todos habilitados. NO se hace clic en
    // "Borrar" (abriría el confirm de borrado).
    await expect(
      tabla.getByRole("button", { name: "Editar", exact: true }),
    ).toHaveCount(n);
    await expect(
      tabla.getByRole("button", { name: "Borrar", exact: true }),
    ).toHaveCount(n);
    for (let i = 0; i < n; i++) {
      await expect(
        filas.nth(i).getByRole("button", { name: "Editar", exact: true }),
      ).toBeEnabled();
      await expect(
        filas.nth(i).getByRole("button", { name: "Borrar", exact: true }),
      ).toBeEnabled();
    }
  });

  test("'Editar' llena el formulario y 'Cancelar' regresa al modo crear (estado local)", async ({
    page,
  }) => {
    const tabla = seccionListado(page).getByRole("table");
    const filaPeluches = tabla
      .getByRole("row")
      .filter({
        has: page.getByRole("cell", { name: "Peluches", exact: true }),
      })
      .first();

    // Entrar al modo edición: el formulario se llena con los datos de la fila.
    await filaPeluches
      .getByRole("button", { name: "Editar", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Editar categoría" }),
    ).toBeVisible();
    await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue(
      "Peluches",
    );
    await expect(page.getByLabel("Slug (URL)")).toHaveValue("peluches");
    await expect(
      page.getByRole("button", { name: "Guardar cambios" }),
    ).toBeVisible();

    // Cancelar regresa al modo alta sin guardar nada (no muta la BD).
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(
      page.getByRole("heading", { name: "Nueva categoría" }),
    ).toBeVisible();
    await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("");
  });
});

/**
 * B7 T5 · Crear y editar una categoría por el panel y verla en el menú de la tienda, en la primera
 * visita (las acciones invalidan `categorias` con `updateTag`). Una categoría activa sale en el
 * menú de TODAS las páginas: corre con el candado de la configuración exclusivo
 * (tests/helpers/candado.ts) y al final la borra por el panel, que también invalida el menú. Va al
 * final del menú (orden 999) para no ser la «primera categoría» que usan otras specs.
 */
test.describe("Panel · Categorías · crear y editar, y sale en el menú de la tienda (B7 T5)", () => {
  test.describe.configure({ mode: "serial" });
  test.use({ configGlobal: "exclusivo" });
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  const SLUG = `${MARCA}-cat`;
  const NOMBRE = `${MARCA} Categoría`;
  const EDITADA = `${MARCA} Categoría editada`;
  const fila = (page: import("@playwright/test").Page, nombre: string) =>
    seccionListado(page).getByRole("row").filter({ has: page.getByRole("cell", { name: nombre, exact: true }) });

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("se crea, se edita y el menú de la tienda la muestra; al borrarla sale del menú", async ({ page, browser }) => {
    test.setTimeout(120_000);
    const tienda = await (await nuevoContexto(browser)).newPage();
    const menu = () => tienda.getByRole("navigation", { name: "Categorías" });
    try {
      // ——— Crear ———
      await page.goto("/panel/categorias");
      await page.getByLabel("Nombre", { exact: true }).fill(NOMBRE);
      await page.getByLabel("Slug (URL)").fill(SLUG);
      await page.getByLabel("Ícono (emoji)").fill("🍡");
      await page.getByLabel("Orden", { exact: true }).fill("999");
      await page.getByRole("button", { name: "Crear categoría" }).click();
      await expect(fila(page, NOMBRE)).toBeVisible();
      await expect(fila(page, NOMBRE).getByText(SLUG, { exact: true })).toBeVisible();
      await expect(fila(page, NOMBRE).getByText("Activa", { exact: true })).toBeVisible();
      expect(
        await consultaPg("select nombre, icono, orden, activo from public.categorias where slug = $1", [SLUG]),
      ).toEqual([{ nombre: NOMBRE, icono: "🍡", orden: 999, activo: true }]);

      await tienda.goto("/");
      await expect(menu().getByRole("link", { name: NOMBRE, exact: true })).toHaveAttribute(
        "href",
        `/catalogo?categoria=${SLUG}`,
      );

      // ——— Editar ———
      await fila(page, NOMBRE).getByRole("button", { name: "Editar", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Editar categoría" })).toBeVisible();
      await page.getByLabel("Nombre", { exact: true }).fill(EDITADA);
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await expect(fila(page, EDITADA)).toBeVisible();
      await expect(fila(page, NOMBRE)).toHaveCount(0);
      expect(await consultaPg("select nombre from public.categorias where slug = $1", [SLUG])).toEqual([
        { nombre: EDITADA },
      ]);

      await tienda.goto("/");
      await expect(menu().getByRole("link", { name: EDITADA, exact: true })).toBeVisible();
      await expect(menu().getByRole("link", { name: NOMBRE, exact: true })).toHaveCount(0);
    } finally {
      // ——— Borrar por el panel: el menú de las demás specs no se queda con ella en la caché ———
      await aceptarConfirmaciones(page);
      await page.goto("/panel/categorias");
      const restante = seccionListado(page)
        .getByRole("row")
        .filter({ has: page.getByText(SLUG, { exact: true }) });
      if ((await restante.count()) > 0) {
        await restante.getByRole("button", { name: "Borrar", exact: true }).click();
        await expect(restante).toHaveCount(0);
      }
      await tienda.goto("/");
      await expect(menu().locator(`a[href="/catalogo?categoria=${SLUG}"]`)).toHaveCount(0);
      await tienda.context().close();
    }
  });
});

/**
 * Catálogo con datos sembrados (Sección 6 §4.1, proyecto «dinero»):
 * - orden por el precio que muestra la tarjeta, con lo agotado al final (A.4);
 * - paginación numerada con aria-current y el foco en los resultados;
 * - preventas agrupadas por mes de llegada.
 * Todo se busca con la MARCA (aislado de otras corridas) y se entra con
 * page.goto (§4.3, regla 5). En serie: una sola siembra para el archivo.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

const DIA = 86_400_000;
const enDias = (n: number) => new Date(Date.now() + n * DIA).toISOString().slice(0, 10);
/** El mismo formato que mesAnio() de src/lib/checkout/entrega.ts (fecha sin hora, en UTC). */
const mesAnio = (fecha: string) =>
  new Intl.DateTimeFormat("es-MX", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${fecha}T12:00:00Z`),
  );
/** /catalogo?q=<MARCA palabra><extra>: solo ve lo sembrado aquí. */
const buscar = (palabra: string, extra = "") =>
  `/catalogo?q=${encodeURIComponent(`${MARCA} ${palabra}`)}${extra}`;
/** Nombres de las tarjetas de la rejilla, en orden. */
const nombres = (page: Page) => page.locator('main a[href^="/producto/"] h3');

const LLEGA_CERCA = enDias(40);
const LLEGA_LEJOS = enDias(200);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  // Orden (§4.1, «catalogo-orden»): el precio de la tarjeta es el de la variante.
  await crearVariante({ nombre: `${MARCA} Orden Uno`, precio: 900, precioOverride: 200 });
  await crearVariante({ nombre: `${MARCA} Orden Dos`, precio: 300 });
  await crearVariante({ nombre: `${MARCA} Orden Tres`, precio: 900 });
  await crearVariante({ nombre: `${MARCA} Orden Agotada`, precio: 100, stock: 0 });
  // Paginación (§4.1, «catalogo-paginacion»): 30 productos, 24 por página.
  await Promise.all(
    Array.from({ length: 30 }, (_, i) => crearVariante({ nombre: `${MARCA} Lote ${i + 1}`, precio: 150 })),
  );
  // Preventas por mes (§4.1, «catalogo-preventas»).
  await crearVariante({ nombre: `${MARCA} Mes Cerca`, precio: 800, stock: 0, esPreventa: true, fechaEstimada: LLEGA_CERCA });
  await crearVariante({ nombre: `${MARCA} Mes Lejos`, precio: 800, stock: 0, esPreventa: true, fechaEstimada: LLEGA_LEJOS });
});

test.afterAll(async () => {
  await limpiarTodo();
});

test.describe("Catálogo sembrado", () => {
  test("«Precio: menor a mayor» usa el precio de la tarjeta y deja lo agotado al final", async ({ page }) => {
    await page.goto(buscar("orden", "&orden=precio_asc"));
    await expect(nombres(page)).toHaveText([
      `${MARCA} Orden Uno`,
      `${MARCA} Orden Dos`,
      `${MARCA} Orden Tres`,
      `${MARCA} Orden Agotada`,
    ]);
    await expect(page.locator('main a[href^="/producto/"]').last()).toContainText(/agotado/i);
    // El aria-label del enlace reemplaza su texto interno: tiene que decir el motivo (Anexo A.4).
    await expect(page.locator('main a[href^="/producto/"]').last()).toHaveAccessibleName(/sin piezas/i);
    await expect(page.locator("aside").getByRole("link", { name: "Precio: menor a mayor" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  test("«Precio: mayor a menor» al revés, con lo agotado también al final", async ({ page }) => {
    await page.goto(buscar("orden", "&orden=precio_desc"));
    await expect(nombres(page)).toHaveText([
      `${MARCA} Orden Tres`,
      `${MARCA} Orden Dos`,
      `${MARCA} Orden Uno`,
      `${MARCA} Orden Agotada`,
    ]);
  });

  test("paginación: la página 2 con aria-current, su estado y el foco en los resultados", async ({ page }) => {
    await page.goto(buscar("lote"));
    const estado = page.locator("main p[role=status]");
    await expect(estado).toHaveText("30 productos · página 1 de 2");
    const paginacion = page.getByRole("navigation", { name: "Paginación del catálogo" });
    await paginacion.getByRole("link", { name: "Página 2" }).click();
    await expect(page).toHaveURL(/pagina=2$/);
    await expect(estado).toHaveText("30 productos · página 2 de 2");
    await expect(paginacion.getByRole("link", { name: "Página 2" })).toHaveAttribute("aria-current", "page");
    await expect(page.locator('main a[href^="/producto/"]')).toHaveCount(6);
    await expect(page.locator("#resultados")).toBeFocused();
  });

  test("Preventas con «Llega antes»: un título por mes, en orden de llegada", async ({ page }) => {
    await page.goto(buscar("mes", "&preventa=1&orden=llegada"));
    const meses = page.locator('main section[aria-labelledby^="mes-"]');
    await expect(meses.locator(":scope > h2")).toHaveText([
      `Llegan en ${mesAnio(LLEGA_CERCA)}`,
      `Llegan en ${mesAnio(LLEGA_LEJOS)}`,
    ]);
    await expect(meses.first().locator("h3")).toHaveText([`${MARCA} Mes Cerca`]);
    await expect(meses.last().locator("h3")).toHaveText([`${MARCA} Mes Lejos`]);
  });
});

test.describe("Ficha: «Más de {serie}» y enlaces de Especificaciones", () => {
  const SERIE = `${MARCA} Ficha Serie`;
  const FABRICANTE = `${MARCA} Ficha Fabricante`;
  const slugSerie = `${MARCA}-ficha-serie`;
  const slugFabricante = `${MARCA}-ficha-fab`;
  let slugUno = "";
  let slugDos = "";

  test.beforeAll(async () => {
    const a = admin();
    const fab = await a.from("fabricantes").insert({ nombre: FABRICANTE, slug: slugFabricante }).select("id").single();
    const serie = await a.from("franquicias").insert({ nombre: SERIE, slug: slugSerie }).select("id").single();
    if (fab.error || !fab.data || serie.error || !serie.data) {
      throw new Error(`siembra: ${fab.error?.message ?? serie.error?.message}`);
    }
    const uno = await crearVariante({
      nombre: `${MARCA} Ficha Uno`,
      precio: 700,
      fabricanteId: fab.data.id,
      franquiciaId: serie.data.id,
    });
    const dos = await crearVariante({ nombre: `${MARCA} Ficha Dos`, precio: 700, franquiciaId: serie.data.id });
    const { data, error } = await a.from("productos").select("id,slug").in("id", [uno.productoId, dos.productoId]);
    if (error || !data) throw new Error(`slugs: ${error?.message}`);
    const filas = data as { id: string; slug: string }[];
    slugUno = filas.find((p) => p.id === uno.productoId)!.slug;
    slugDos = filas.find((p) => p.id === dos.productoId)!.slug;
  });

  test("la ficha ofrece «Más de {serie}» sin repetirse a sí misma", async ({ page }) => {
    await page.goto(`/producto/${slugUno}`);
    const mas = page.getByRole("region", { name: `Más de ${SERIE}` });
    await expect(mas.locator(`a[href="/producto/${slugDos}"]`)).toBeVisible();
    await expect(mas.locator(`a[href="/producto/${slugUno}"]`)).toHaveCount(0);
  });

  test("Fabricante y Serie enlazan a su filtro del catálogo", async ({ page }) => {
    await page.goto(`/producto/${slugUno}`);
    const espec = page.getByRole("region", { name: "Especificaciones" });
    await expect(espec.getByRole("link", { name: FABRICANTE })).toHaveAttribute(
      "href",
      `/catalogo?fabricante=${slugFabricante}`,
    );
    const serie = espec.getByRole("link", { name: SERIE });
    await expect(serie).toHaveAttribute("href", `/catalogo?franquicia=${slugSerie}`);
    await serie.click();
    await expect(page).toHaveURL(new RegExp(`/catalogo\\?franquicia=${slugSerie}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(SERIE);
    await expect(page.locator(`main a[href="/producto/${slugDos}"]`)).toBeVisible();
  });
});

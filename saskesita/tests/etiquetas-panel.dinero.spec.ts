/**
 * E2E DINERO · Series y Fabricantes en el panel (Sección 6 §2.9, fase 7a).
 * MUTA la base local: todo lleva la MARCA y se limpia con limpiarTodo (la
 * limpieza borra fabricantes y series con slug `${MARCA}-%`).
 *
 * Sesión de administradora desde tests/.auth/admin.json (la guarda
 * auth.setup.ts), como admin-productos-crud.dinero.spec.ts.
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

const SESION_ADMIN = "tests/.auth/admin.json";
const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));

test.use({
  storageState: HAY_SESION_ADMIN ? SESION_ADMIN : { cookies: [], origins: [] },
});

/** Inserta con service_role y devuelve el id. */
async function insertar(tabla: "fabricantes" | "franquicias", fila: object) {
  const { data, error } = await admin().from(tabla).insert(fila).select("id").single();
  if (error || !data) throw new Error(`siembra ${tabla}: ${error?.message}`);
  return (data as { id: string }).id;
}

/** Siembra un producto con la serie o el fabricante dados. */
async function productoCon(cambios: object): Promise<string> {
  const { productoId } = await crearVariante({ precio: 300 });
  const { error } = await admin().from("productos").update(cambios).eq("id", productoId);
  if (error) throw new Error(`siembra producto: ${error.message}`);
  return productoId;
}

test.describe("Panel · Series y Fabricantes", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión admin (tests/.auth/admin.json): se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("el menú lleva a Series y a Fabricantes y marca el activo", async ({ page }) => {
    await page.goto("/panel/categorias");
    const nav = page.getByRole("navigation", { name: "Secciones del panel" });
    await nav.getByRole("link", { name: "Series", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Series", exact: true, level: 1 }),
    ).toBeVisible();
    await expect(nav.getByRole("link", { name: "Series", exact: true })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await nav.getByRole("link", { name: "Fabricantes", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Fabricantes", exact: true, level: 1 }),
    ).toBeVisible();
  });

  test("crea una serie con otros nombres; un nombre repetido da un mensaje amable", async ({
    page,
  }) => {
    const nombre = `${MARCA} Jujutsu Kaisen`;
    await page.goto("/panel/series");
    await page.getByLabel("Nombre", { exact: true }).fill(nombre);
    await page.getByLabel("Slug (URL)").fill(`${MARCA}-jujutsu`);
    await page.getByLabel("Otros nombres").fill("JJK, Jujutsu, jjk");
    await page.getByRole("button", { name: "Crear serie" }).click();
    await expect(page.getByRole("cell", { name: nombre, exact: true })).toBeVisible();
    const { data } = await admin()
      .from("franquicias")
      .select("alias, activo, en_portada")
      .eq("slug", `${MARCA}-jujutsu`)
      .single();
    expect(data).toEqual({ alias: ["JJK", "Jujutsu"], activo: true, en_portada: false });

    // Otra grafía del mismo nombre choca con el índice único normalizado (23505).
    await page.getByLabel("Nombre", { exact: true }).fill(nombre.toUpperCase());
    await page.getByLabel("Slug (URL)").fill(`${MARCA}-jujutsu-2`);
    await page.getByRole("button", { name: "Crear serie" }).click();
    // Acotado al formulario: en <main> también vive el banner rojo del panel
    // (role=alert), que sale con cualquier alerta de alertas_panel(), p. ej. una
    // corrida fallida de pg_cron en las últimas 24 h; y fuera de <main> está el
    // anunciador de rutas de Next, que también tiene role=alert.
    const formulario = page
      .getByRole("main")
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Nueva serie", exact: true }) });
    await expect(formulario.getByRole("alert")).toHaveText(
      "Ya existe una serie con ese nombre o ese slug.",
    );
  });

  test("crea un fabricante", async ({ page }) => {
    const nombre = `${MARCA} Bandai Spirits`;
    await page.goto("/panel/fabricantes");
    await page.getByLabel("Nombre", { exact: true }).fill(nombre);
    await page.getByLabel("Otros nombres").fill("BS");
    await page.getByRole("button", { name: "Crear fabricante" }).click();
    await expect(page.getByRole("cell", { name: nombre, exact: true })).toBeVisible();
    const { data } = await admin()
      .from("fabricantes")
      .select("slug, alias")
      .eq("nombre", nombre)
      .single();
    expect(data).toEqual({ slug: `${MARCA}-bandai-spirits`, alias: ["BS"] });
  });

  test("cambiar el slug de una serie con productos avisa y, si se cancela, no cambia nada", async ({
    page,
  }) => {
    const nombre = `${MARCA} Sanrio`;
    const serieId = await insertar("franquicias", { nombre, slug: `${MARCA}-sanrio` });
    await productoCon({ franquicia_id: serieId });

    await page.goto("/panel/series");
    await page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: nombre, exact: true }) })
      .getByRole("button", { name: "Editar" })
      .click();
    await page.getByLabel("Slug (URL)").fill(`${MARCA}-sanrio-nuevo`);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("el enlace anterior dejará de mostrar productos");
    await dialogo.getByRole("button", { name: "No, volver" }).click();
    await expect(dialogo).toHaveCount(0);
    const { data } = await admin().from("franquicias").select("slug").eq("id", serieId).single();
    expect(data!.slug).toBe(`${MARCA}-sanrio`);
  });

  test("borrar un fabricante avisa cuántos productos pierde y limpia su marca", async ({
    page,
  }) => {
    const nombre = `${MARCA} Bandai`;
    const fabricanteId = await insertar("fabricantes", { nombre, slug: `${MARCA}-bandai` });
    const productoId = await productoCon({ fabricante_id: fabricanteId, marca: nombre });

    await page.goto("/panel/fabricantes");
    // Celda exacta: con hasText, «${MARCA} Bandai» también atraparía la fila de
    // «${MARCA} Bandai Spirits» del caso anterior (misma MARCA en el worker).
    const fila = page
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: nombre, exact: true }) });
    await fila.getByRole("button", { name: "Borrar" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("se quitará de 1 producto(s) y se borrará su marca");
    await dialogo.locator("[data-confirmar]").click();
    await expect(fila).toHaveCount(0);
    const { data } = await admin()
      .from("productos")
      .select("fabricante_id, marca")
      .eq("id", productoId)
      .single();
    expect(data).toEqual({ fabricante_id: null, marca: null });
  });
});

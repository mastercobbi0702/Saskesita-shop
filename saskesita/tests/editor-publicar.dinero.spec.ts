/**
 * E2E · editor de producto (spec panel-hoy §6): sin foto ni país se guarda como
 * borrador pero no se publica; con los dos, sí. El aviso dice qué falta y la
 * vista previa muestra la tarjeta y las especificaciones. Uno que ya estaba
 * activo sin foto se sigue editando (supuesto 7), pero sin país no se guarda
 * hasta escribirlo (B2 T9, A/H13: T&C 3.5).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Publicar desde el editor de producto", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  test("sin foto ni país: aviso, no se publica y sí se guarda como borrador; con los dos se publica", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const nombre = `${MARCA} Figura publicar`;
    const slug = `${MARCA}-publicar`;
    const aviso = page.locator("[data-aviso-publicar]");
    const vista = page.getByRole("region", { name: "Así se verá en la tienda" });

    await page.goto("/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("350");
    await expect(aviso).toHaveText(
      "Le falta una foto y el país de origen: puedes guardarlo como borrador, pero no publicarlo.",
    );
    await expect(vista.getByText(nombre)).toBeVisible();
    await expect(vista.getByText("$350.00")).toBeVisible();

    // Activo sin foto ni país: el servidor no lo crea.
    await page.getByLabel("Estado", { exact: true }).selectOption("activo");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(
      page.getByText("Para publicarlo falta una foto y el país de origen. Guárdalo como borrador y complétalo."),
    ).toBeVisible({ timeout: 15_000 });
    expect(new URL(page.url()).pathname).toBe("/panel/productos/nuevo");
    const { count } = await admin().from("productos").select("id", { count: "exact", head: true }).eq("slug", slug);
    expect(count).toBe(0);

    // Como borrador sí se guarda.
    await page.getByLabel("Estado", { exact: true }).selectOption("borrador");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    const { data: creado } = await admin().from("productos").select("id, estado").eq("slug", slug).single();
    expect(creado!.estado).toBe("borrador");

    // Con foto y país se publica; la vista previa los muestra.
    await page.goto(`/panel/productos/${creado!.id}/editar`);

    // Pasar de borrador a activo sin foto ni país: la Server Action de edición tampoco lo deja.
    await page.getByLabel("Estado", { exact: true }).selectOption("activo");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(
      page.getByText("Para publicarlo falta una foto y el país de origen. Guárdalo como borrador y complétalo."),
    ).toBeVisible({ timeout: 15_000 });
    const { data: sigue } = await admin().from("productos").select("estado").eq("id", creado!.id).single();
    expect(sigue!.estado).toBe("borrador");

    await page.getByLabel("País de origen").fill("Japón");
    await subirFotoDePrueba(page);
    await expect(aviso).toHaveText("");
    await expect(vista.getByText("País de origen")).toBeVisible();
    await expect(vista.getByText("Japón")).toBeVisible();
    await expect(vista.locator("img")).toHaveCount(1);
    await page.getByLabel("Estado", { exact: true }).selectOption("activo");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    const { data: publicado } = await admin()
      .from("productos")
      .select("estado, pais_origen, imagenes")
      .eq("id", creado!.id)
      .single();
    expect(publicado).toMatchObject({ estado: "activo", pais_origen: "Japón" });
    expect(publicado!.imagenes).toHaveLength(1);
  });

  test("uno que ya estaba activo sin foto se sigue editando", async ({ page }) => {
    const v = await crearVariante({ precio: 200 });
    await page.goto(`/panel/productos/${v.productoId}/editar`);
    await expect(page.locator("[data-aviso-publicar]")).toHaveText(
      "Le falta una foto. Ya está publicado: complétalo pronto (sale en «Hoy» hasta entonces).",
    );
    await page.getByLabel("Precio base").fill("250");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    const { data } = await admin().from("productos").select("estado, precio_base").eq("id", v.productoId).single();
    expect(data!.estado).toBe("activo");
    expect(Number(data!.precio_base)).toBe(250);
  });

  test("uno que ya estaba activo sin país no se guarda hasta escribirlo (A/H13)", async ({ page }) => {
    if (TIENDA_ENCENDIDA) {
      // Con la tienda encendida (B7 T2) no puede existir: el activar no enciende con uno así
      // (compuerta productos_sin_pais) y la 0046 no deja guardarlo.
      await expect(crearVariante({ precio: 200, paisOrigen: null })).rejects.toThrow(/PAIS_ORIGEN_REQUERIDO/);
      return;
    }
    const v = await crearVariante({ precio: 200, paisOrigen: null });
    await page.goto(`/panel/productos/${v.productoId}/editar`);
    await expect(page.locator("[data-aviso-publicar]")).toHaveText(
      "Le falta una foto y el país de origen. Ya está publicado: para guardar cambios escribe su país de origen.",
    );
    await page.getByLabel("Precio base").fill("250");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Para publicar el producto, escribe su país de origen.")).toBeVisible({
      timeout: 15_000,
    });
    const { data: sigue } = await admin().from("productos").select("precio_base").eq("id", v.productoId).single();
    expect(Number(sigue!.precio_base)).toBe(200);

    await page.getByLabel("País de origen").fill("Japón");
    await expect(page.locator("[data-aviso-publicar]")).toHaveText(
      "Le falta una foto. Ya está publicado: complétalo pronto (sale en «Hoy» hasta entonces).",
    );
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    const { data } = await admin()
      .from("productos")
      .select("estado, precio_base, pais_origen")
      .eq("id", v.productoId)
      .single();
    expect(data).toMatchObject({ estado: "activo", pais_origen: "Japón" });
    expect(Number(data!.precio_base)).toBe(250);
  });
});

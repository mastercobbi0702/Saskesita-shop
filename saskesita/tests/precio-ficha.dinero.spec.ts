/**
 * B7 T7 (inv: Catálogo 7) · El precio que ve la clienta es el que puso la dueña. Si la ficha, la
 * tarjeta o la portada se quedaran con el precio viejo, vería uno y pagaría otro.
 *
 *  - La dueña cambia el precio base en el editor (/panel/productos/<id>/editar) y la ficha, la
 *    tarjeta del catálogo y la de «Lo más nuevo» en la portada muestran el nuevo en la siguiente
 *    visita. Las tres lecturas se cachean 60 s con la etiqueta `productos`; el editor la invalida
 *    con `updateTag` (R10). Por eso, antes del segundo cambio, se visitan para dejar el precio
 *    anterior en la caché: si después sale el viejo, es una falla de `updateTag`, no de la prueba.
 *  - Una variante con precio propio (puesto en el editor): al elegirla, la ficha cambia el precio.
 *
 * El catálogo sin búsqueda y «Lo más nuevo» ordenan por la fecha de alta: la pieza se siembra con
 * la de mañana para que vaya primero aunque otras pruebas siembren en paralelo. Proyecto `dinero`
 * con la sesión de la administradora; limpia por MARCA.
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

async function slugDe(productoId: string): Promise<string> {
  const [{ slug }] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [productoId]);
  return slug;
}

/** Abre el editor del producto, deja que `cambiar` toque el formulario y guarda. */
async function editar(page: Page, productoId: string, cambiar: () => Promise<void>): Promise<void> {
  await page.goto(`/panel/productos/${productoId}/editar`);
  await expect(page.getByRole("heading", { level: 1, name: "Editar producto" })).toBeVisible();
  await cambiar();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await page.waitForURL("**/panel/productos", { timeout: 20_000 });
}

/** Un control de la ficha, ya hidratado (un clic antes de hidratar se pierde). */
async function hidratado(control: Locator): Promise<void> {
  await expect
    .poll(() => control.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), {
      timeout: 20_000,
    })
    .toBe(true);
}

test.describe("E2E · el precio de la ficha, la tarjeta y la portada (B7 T7)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("la dueña cambia el precio en el editor y la ficha, la tarjeta del catálogo y la portada lo muestran al volver a entrar", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const nombre = `${MARCA} Precio Cambiado`;
    const v = await crearVariante({ nombre, precio: 487.35, stock: 5 });
    await consultaPg("update public.productos set creado_en = now() + interval '1 day' where id = $1", [v.productoId]);
    const slug = await slugDe(v.productoId);

    const main = page.locator("main");
    const tarjetaCatalogo = main.getByRole("link", { name: `Ver producto: ${nombre}` });
    const tarjetaPortada = page
      .locator("section", { has: page.getByRole("heading", { name: "Lo más nuevo" }) })
      .getByRole("link", { name: `Ver producto: ${nombre}` });

    /** Las tres pantallas, una visita cada una, con `precio` y sin `anterior`. */
    const revisar = (precio: string, anterior: string) =>
      test.step(`la ficha, el catálogo y la portada dicen ${precio}`, async () => {
        await page.goto(`/producto/${slug}`);
        await expect(page.getByRole("heading", { level: 1, name: nombre })).toBeVisible();
        await expect(main.getByText(precio, { exact: true })).toBeVisible();
        await expect(main.getByText(anterior, { exact: true })).toHaveCount(0);

        await page.goto("/catalogo");
        await expect(tarjetaCatalogo).toContainText(precio);
        await expect(tarjetaCatalogo).not.toContainText(anterior);

        await page.goto("/");
        await expect(tarjetaPortada).toContainText(precio);
        await expect(tarjetaPortada).not.toContainText(anterior);
      });

    // 1) Primer cambio: invalida `productos`, y las tres lecturas ya traen la pieza sembrada.
    await editar(page, v.productoId, () => page.getByLabel("Precio base").fill("552.10"));
    expect(await consultaPg("select precio_base::text from public.productos where id = $1", [v.productoId])).toEqual([
      { precio_base: "552.10" },
    ]);
    await revisar("$552.10", "$487.35");

    // 2) Con $552.10 ya en la caché de las tres, otro cambio: la siguiente visita trae el nuevo.
    await editar(page, v.productoId, () => page.getByLabel("Precio base").fill("613.45"));
    await revisar("$613.45", "$552.10");
  });

  test("al elegir la variante con precio propio, la ficha cambia el precio", async ({ page }) => {
    test.setTimeout(120_000);
    const nombre = `${MARCA} Precio Variante`;
    const v = await crearVariante({ nombre, precio: 430.25, stock: 4 });
    const slug = await slugDe(v.productoId);
    // Una segunda talla, todavía con el precio base: la dueña le pone el suyo en el editor.
    const { data: grande, error } = await admin()
      .from("variantes")
      .insert({ producto_id: v.productoId, talla: "L", color: "Rosa", sku: `${slug}-l`, activo: true })
      .select("id")
      .single();
    if (error || !grande) throw new Error(`variante L: ${error?.message}`);
    const { error: errorInventario } = await admin()
      .from("inventario")
      .insert({ variante_id: grande.id, stock_actual: 4, stock_reservado: 0 });
    if (errorInventario) throw new Error(`inventario de la L: ${errorInventario.message}`);

    await editar(page, v.productoId, async () => {
      const filaGrande = page
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: "Variantes" }) })
        .locator("tbody tr")
        .filter({ has: page.locator(`input[value="${slug}-l"]`) });
      await filaGrande.getByPlaceholder("Base").fill("575.80");
    });
    expect(
      await consultaPg("select talla, precio_override::text from public.variantes where producto_id = $1 order by talla", [
        v.productoId,
      ]),
    ).toEqual([
      { talla: "L", precio_override: "575.80" },
      { talla: "U", precio_override: null },
    ]);

    await page.goto(`/producto/${slug}`);
    const main = page.locator("main");
    const tallas = page.getByRole("group", { name: "Talla", exact: true });
    // Sin talla elegida, el precio más bajo de las dos.
    await expect(main.getByText("$430.25", { exact: true })).toBeVisible();
    await expect(main.getByText("$575.80", { exact: true })).toHaveCount(0);

    // El radio nativo va oculto (sr-only) dentro de su etiqueta: se pulsa la etiqueta, como la clienta.
    await hidratado(tallas.getByRole("radio", { name: "L", exact: true }));
    await tallas.getByText("L", { exact: true }).click();
    await expect(tallas.getByRole("radio", { name: "L", exact: true })).toBeChecked();
    await expect(main.getByText("$575.80", { exact: true })).toBeVisible();
    await expect(main.getByText("$430.25", { exact: true })).toHaveCount(0);

    await tallas.getByText("U", { exact: true }).click();
    await expect(tallas.getByRole("radio", { name: "U", exact: true })).toBeChecked();
    await expect(main.getByText("$430.25", { exact: true })).toBeVisible();
    await expect(main.getByText("$575.80", { exact: true })).toHaveCount(0);
  });
});

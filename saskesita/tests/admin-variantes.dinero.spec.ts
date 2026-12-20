/**
 * B7 T5 (inv: Panel 6) · Variantes y fotos por el editor de /panel/productos:
 *  - un producto con 3 variantes (Rosa, Azul, Verde) y la Azul ya vendió una pieza;
 *  - quitar la Azul en el editor la DESACTIVA (C-011): sigue en la base con su bitácora de
 *    inventario y la liga de su pedido, deja de ofrecerse en la ficha y no vuelve al editor;
 *  - quitar la primera foto hace principal a la segunda, y la ficha la muestra primero.
 * Proyecto `dinero` con la sesión de la administradora; limpia por MARCA.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin, crearAdmin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const FOTOS = ["/stickers/saskesita-04.png", "/stickers/saskesita-05.png"];

test.describe("E2E · variantes y foto principal por el editor (B7 T5)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("quitar la variante que ya vendió la retira sin borrar su historial; la foto nueva principal sale en la ficha", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const rosa = await crearVariante({ precio: 380, stock: 5 });
    const { data: prod } = await admin()
      .from("productos")
      .update({ imagenes: FOTOS })
      .eq("id", rosa.productoId)
      .select("slug, nombre")
      .single();
    const { slug, nombre } = prod!;
    const ids: Record<string, string> = { Rosa: rosa.varianteId };
    for (const color of ["Azul", "Verde"]) {
      const { data } = await admin()
        .from("variantes")
        .insert({ producto_id: rosa.productoId, talla: "U", color, sku: `${slug}-${color.toLowerCase()}`, activo: true })
        .select("id")
        .single();
      await admin().from("inventario").insert({ variante_id: data!.id, stock_actual: 5, stock_reservado: 0 });
      ids[color] = data!.id;
    }
    // La Azul vende una pieza: pedido aprobado por la administradora.
    const jefa = await crearAdmin();
    const pedido = await pedir([{ variante_id: ids.Azul, cantidad: 1 }]);
    await aprobarPorRpc(jefa, pedido);
    const historial = async () =>
      (
        await consultaPg<{ movimientos: string; renglones: string }>(
          `select (select count(*) from public.movimientos_inventario where variante_id = $1) as movimientos,
                  (select count(*) from public.pedido_items where variante_id = $1) as renglones`,
          [ids.Azul],
        )
      )[0];
    const antes = await historial();
    expect(Number(antes.movimientos)).toBeGreaterThan(0);
    expect(Number(antes.renglones)).toBe(1);

    // La ficha ofrece los tres colores y abre con la primera foto.
    const colores = page.getByRole("group", { name: "Color", exact: true }).getByRole("radio");
    await page.goto(`/producto/${slug}`);
    const galeria = page.getByRole("group", { name: `Fotos de ${nombre}` });
    await expect(galeria.locator("img").first()).toHaveAttribute("src", /saskesita-04\.png/);
    await expect(page.locator('input[name="color"]')).toHaveCount(3);

    // ——— Editor: quitar la Azul y la primera foto ———
    await page.goto(`/panel/productos/${rosa.productoId}/editar`);
    const filas = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) })
      .locator("tbody tr");
    await expect(filas).toHaveCount(3);
    const azul = filas.filter({ has: page.locator(`input[value="${slug}-azul"]`) });
    await expect(azul).toHaveCount(1);
    await azul.getByRole("button", { name: "Quitar variante" }).click();
    await expect(filas).toHaveCount(2);

    const miniaturas = page.getByRole("img", { name: "Imagen del producto" });
    await expect(miniaturas).toHaveCount(2);
    await page.getByRole("button", { name: "Quitar imagen" }).first().click();
    await expect(miniaturas).toHaveCount(1);
    await expect(miniaturas.first()).toHaveAttribute("src", FOTOS[1]);

    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });

    // Base: la Azul sigue, retirada, con su bitácora y la liga de su pedido; la foto principal cambió.
    expect(
      await consultaPg("select color, activo from public.variantes where producto_id = $1 order by creado_en", [
        rosa.productoId,
      ]),
    ).toEqual([
      { color: "Rosa", activo: true },
      { color: "Azul", activo: false },
      { color: "Verde", activo: true },
    ]);
    expect(await historial()).toEqual(antes);
    expect(
      (await consultaPg<{ imagenes: string[] }>("select imagenes from public.productos where id = $1", [rosa.productoId]))[0]
        .imagenes,
    ).toEqual([FOTOS[1]]);

    // El editor ya no la carga como si se vendiera.
    await page.goto(`/panel/productos/${rosa.productoId}/editar`);
    await expect(filas).toHaveCount(2);
    await expect(page.locator(`input[value="${slug}-azul"]`)).toHaveCount(0);

    // La ficha: sin la Azul y con la foto nueva primero, en la primera visita (updateTag «productos»).
    await page.goto(`/producto/${slug}`);
    await expect(galeria.locator("img").first()).toHaveAttribute("src", /saskesita-05\.png/);
    await expect(page.locator('input[name="color"]')).toHaveCount(2);
    await expect(page.locator('input[name="color"][value="Azul"]')).toHaveCount(0);
    await expect(colores).toHaveCount(2);
  });
});

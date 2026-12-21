/**
 * B7-bis T7 · P19/6 · El panel desde el celular (WebKit con el perfil de iPhone 13, 390 px), de la
 * pantalla a la base: capturar la guía de un pedido, cancelar uno pendiente, ajustar inventario y
 * dar de alta un producto con su foto. La foto entra por el mismo `<input type="file"
 * accept="image/*">` que en el iPhone ofrece la cámara; aquí se le entrega el archivo.
 * Sesión de la administradora (auth.setup), como panel-movil.movil.spec.ts. Todo lleva la MARCA.
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir } from "./helpers/pedido-y-pago";
import { crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";

test.use({ storageState: ESTADO_SESION });

const estadoDe = async (id: string) =>
  (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [id]))[0].estado;

/** Una sección del detalle del pedido por su título. */
const seccion = (page: Page, titulo: string): Locator =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: titulo, exact: true }) });

/** Sin scroll horizontal: todo cabe en los 390 px del iPhone. */
async function sinScrollHorizontal(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
}

test.describe("E2E · B7-bis T7: el panel desde el celular, de la pantalla a la base (P19/6)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    jefa = await crearAdmin();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  test("capturar la paquetería y la guía de un pedido pagado", async ({ page }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 290, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);
    const guia = `${MARCA}-CEL`;

    await ir(page, `/panel/pedidos/${p.id}`);
    await sinScrollHorizontal(page);
    const acciones = seccion(page, "Acciones");
    // Un toque antes de hidratar no dispara nada: se repite hasta que el pedido queda enviado.
    await expect(async () => {
      if ((await estadoDe(p.id)) !== "enviado") {
        await acciones.getByRole("button", { name: /Estafeta/ }).tap({ timeout: 2_000 });
        await acciones.getByPlaceholder("Número de guía de la paquetería…").fill(guia, { timeout: 2_000 });
        await acciones.getByRole("button", { name: "✓ Marcar como enviado" }).tap({ timeout: 2_000 });
      }
      expect(await estadoDe(p.id)).toBe("enviado");
    }).toPass({ timeout: 40_000 });
    expect(
      await consultaPg<{ paqueteria: string; guia: string }>(
        "select paqueteria::text as paqueteria, guia_tracking as guia from public.pedidos where id = $1",
        [p.id],
      ),
    ).toEqual([{ paqueteria: "estafeta", guia }]);
  });

  test("cancelar un pedido pendiente con su causa", async ({ page }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 310, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    await ir(page, `/panel/pedidos/${p.id}`);
    const zona = page.getByRole("region", { name: "Cancelar pedido" });
    await expect(async () => {
      if (!(await zona.getByLabel("Causa de la cancelación").isVisible())) {
        await zona.getByRole("button", { name: "✕ Cancelar pedido" }).tap({ timeout: 2_000 });
      }
      await expect(zona.getByLabel("Causa de la cancelación")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await sinScrollHorizontal(page);
    await zona.getByLabel("Causa de la cancelación").selectOption("error_inventario");
    await zona.getByLabel("Nota interna (no le llega a la clienta)").fill("Cancelado desde el celular");
    await zona.getByRole("button", { name: "✕ Confirmar cancelación" }).tap();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").tap();
    await expect.poll(() => estadoDe(p.id), { timeout: 15_000 }).toBe("cancelado");
    expect(
      await consultaPg<{ origen: string }>("select cancelado_origen::text as origen from public.pedidos where id = $1", [p.id]),
    ).toEqual([{ origen: "panel" }]);
  });

  test("ajustar el inventario de una variante buscada", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 270, stock: 2, nombre: `${MARCA} Ajuste desde el celular` });
    const [{ sku }] = await consultaPg<{ sku: string }>("select sku from public.variantes where id = $1", [v.varianteId]);

    await ir(page, `/panel/inventario?q=${encodeURIComponent(sku)}`);
    await sinScrollHorizontal(page);
    const renglon = page
      .locator("#contenido")
      .getByRole("listitem")
      .filter({ has: page.getByText("Stock", { exact: true }) });
    await expect(renglon).toHaveCount(1);
    await renglon.getByRole("button", { name: "Sumar uno" }).tap();
    await renglon.getByRole("button", { name: "Sumar uno" }).tap();
    await renglon.getByLabel("Motivo").selectOption("reabasto");
    await renglon.getByLabel("Nota").fill("Llegó desde el celular");
    await expect(renglon.getByRole("status", { name: "Stock resultante" })).toHaveText("4");
    await renglon.getByRole("button", { name: "Guardar" }).tap();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, ajustar" }).tap();
    await expect(renglon.getByText("✓ Guardado")).toBeVisible();

    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
    expect(
      await consultaPg<{ delta: number; motivo: string; nota: string }>(
        "select delta, motivo::text as motivo, nota from public.movimientos_inventario where variante_id = $1",
        [v.varianteId],
      ),
    ).toEqual([{ delta: 2, motivo: "reabasto", nota: "Llegó desde el celular" }]);
  });

  test("dar de alta un producto con su foto", async ({ page }) => {
    test.setTimeout(150_000);
    const nombre = `${MARCA} Alta desde el celular`;
    const slug = `${MARCA}-alta-celular`;

    await ir(page, "/panel/productos/nuevo");
    await sinScrollHorizontal(page);
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("420");
    await page.getByLabel("Estado").selectOption("activo");
    await page.getByLabel("País de origen").fill("Japón");
    await subirFotoDePrueba(page);
    const fila = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) })
      .locator("tbody tr")
      .first();
    await fila.getByPlaceholder("—").first().fill("U");
    await fila.getByPlaceholder("SKU").fill(`${slug}-u`);
    await fila.getByLabel("Stock").fill("3");
    await page.getByRole("button", { name: "Crear producto" }).tap();
    await page.waitForURL("**/panel/productos", { timeout: 30_000 });

    expect(
      await consultaPg<{ estado: string; precio: number; fotos: number; stock: number }>(
        `select p.estado::text as estado, p.precio_base::float8 as precio, cardinality(p.imagenes)::int as fotos,
                i.stock_actual as stock
           from public.productos p join public.variantes v on v.producto_id = p.id
           join public.inventario i on i.variante_id = v.id
          where p.slug = $1`,
        [slug],
      ),
    ).toEqual([{ estado: "activo", precio: 420, fotos: 1, stock: 3 }]);
  });
});

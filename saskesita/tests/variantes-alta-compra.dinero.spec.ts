/**
 * H6 · PANT-PANEL/2: un producto con varias variantes, dado de alta por la pantalla y comprado en una.
 *  1. La administradora lo crea en /panel/productos/nuevo (no por SQL): tres tallas con su propio
 *     stock, «Chica» 3, «Mediana» 0 y «Grande» 1 a su propio precio, con foto y país para publicarlo.
 *     La base guarda cada talla con su inventario.
 *  2. La clienta, en la ficha, elige la talla: cada una dice sus piezas («¡Últimas 3 piezas!»,
 *     «¡Última pieza!»), la «Mediana» sin piezas dice «Agotado» y no se puede agregar, y la «Grande»
 *     cambia el precio y no deja pasar de 1 pieza.
 *  3. Compra la «Grande» con el checkout completo: el renglón del pedido lleva esa variante a su precio,
 *     la reserva sube SOLO en ella y las otras dos quedan intactas; la ficha ya la da por agotada y la
 *     «Chica» sigue con sus 3. El detalle del pedido en el panel muestra «Grande».
 * Proyecto `dinero`: `page` lleva la sesión de la administradora y la clienta va en un contexto sin
 * sesión y con su IP. Pasa con la tienda apagada y con toda la suite encendida (TIENDA_ENCENDIDA=1).
 * Todo lleva la MARCA; las fotos y las filas se borran al final.
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { tiendaEncendida } from "./helpers/checkout";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { correoSimulacion, ir, llenarCheckout, mxn, numeroAlConfirmar, pedidoEnBase } from "./helpers/simulacion";

test.use({ storageState: ESTADO_SESION });

/** Las tallas que se capturan en el formulario, en su orden. */
const TALLAS = [
  { talla: "Chica", stock: 3, precio: null },
  { talla: "Mediana", stock: 0, precio: null },
  { talla: "Grande", stock: 1, precio: 450 },
] as const;
const PRECIO_BASE = 400;

/** Espera a que React hidrate el botón (sin eso, un clic temprano se pierde; ver carrito.publico.spec.ts). */
async function hidratado(boton: Locator): Promise<void> {
  await expect
    .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
    .toBe(true);
}

/** Elige la talla en la ficha (el chip es la etiqueta del radio). */
async function elegirTalla(page: Page, talla: string): Promise<void> {
  await page.locator("label").filter({ hasText: new RegExp(`^${talla}$`) }).click();
  await expect(page.getByRole("radio", { name: talla, exact: true })).toBeChecked();
}

test.describe("E2E · producto con varias variantes: alta en el panel y compra de una (H6, PANT-PANEL/2)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  test("la administradora da de alta tres tallas con su stock; la clienta compra la «Grande» y solo baja esa", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const nombre = `${MARCA} Playera con tallas`;
    const slug = `${MARCA}-h6-tallas`;

    // ——— 1. Alta por la pantalla ———
    await ir(page, "/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill(String(PRECIO_BASE));
    await page.getByLabel("Estado").selectOption("activo");
    await page.getByLabel("País de origen").fill("Japón");
    await subirFotoDePrueba(page);

    const filas = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Variantes" }) })
      .locator("tbody tr");
    await expect(filas).toHaveCount(1);
    for (const [i, t] of TALLAS.entries()) {
      if (i > 0) {
        await page.getByRole("button", { name: "+ Agregar variante" }).click();
        await expect(filas).toHaveCount(i + 1);
      }
      const fila = filas.nth(i);
      // Talla: el primer campo con «—» de la fila (el segundo es el color).
      await fila.getByPlaceholder("—").first().fill(t.talla);
      await fila.getByPlaceholder("SKU").fill(`${MARCA}-h6-${t.talla.toLowerCase()}`);
      await fila.getByLabel("Stock").fill(String(t.stock));
      if (t.precio != null) await fila.getByPlaceholder("Base").fill(String(t.precio));
    }
    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });
    await expect(page.getByRole("row").filter({ hasText: nombre })).toBeVisible({ timeout: 10_000 });

    // Base: el producto activo con sus tres tallas, cada una con su precio y su inventario.
    const variantes = await consultaPg<{ id: string; talla: string; precio: number | null; stock: number; reservado: number }>(
      `select v.id, v.talla, v.precio_override::float8 as precio, i.stock_actual as stock, i.stock_reservado as reservado
         from public.variantes v
         join public.productos p on p.id = v.producto_id
         join public.inventario i on i.variante_id = v.id
        where p.slug = $1 and p.estado = 'activo' and v.activo
        order by v.talla`,
      [slug],
    );
    const porTalla = (a: { talla: string }, b: { talla: string }) => a.talla.localeCompare(b.talla);
    expect(variantes.map(({ talla, precio, stock, reservado }) => ({ talla, precio, stock, reservado })).sort(porTalla)).toEqual(
      TALLAS.map(({ talla, precio, stock }) => ({ talla, precio, stock, reservado: 0 })).sort(porTalla),
    );
    const id = Object.fromEntries(variantes.map((v) => [v.talla, v.id])) as Record<(typeof TALLAS)[number]["talla"], string>;

    // ——— 2. La ficha deja elegir la talla y dice lo que hay de cada una ———
    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    await ir(clienta, `/producto/${slug}`);
    const titulo = clienta.getByRole("heading", { level: 1, name: nombre });
    await expect(titulo).toBeVisible();
    // El bloque de la ficha con el título, el precio y la selección (sin los «relacionados», que también llevan precios).
    const ficha = titulo.locator("xpath=..");
    await expect(clienta.getByRole("group", { name: "Talla" }).getByRole("radio")).toHaveCount(3);

    const elegir = clienta.getByRole("button", { name: "Elige una opción" });
    const agregar = clienta.getByRole("button", { name: "Agregar al carrito" });
    const mas = clienta.getByRole("button", { name: "Agregar una unidad" });
    // Sin talla elegida no se puede agregar.
    await expect(elegir).toBeDisabled();
    await expect(clienta.getByText("Disponibilidad: Elige una opción")).toBeVisible();
    await hidratado(elegir);

    const encendida = await tiendaEncendida();
    /** La talla sin piezas: «Agotado» y ningún botón para agregarla. Encendida, ofrece «Avísame». */
    async function sinPiezas(): Promise<void> {
      await expect(clienta.getByText("Disponibilidad: Agotado")).toBeVisible();
      await expect(agregar).toHaveCount(0);
      if (encendida) {
        await expect(clienta.getByRole("form", { name: "Avísame cuando vuelva" })).toBeVisible();
      } else {
        await expect(clienta.getByRole("button", { name: "Agotado" })).toBeDisabled();
      }
    }

    await elegirTalla(clienta, "Chica");
    await expect(clienta.getByText("Disponibilidad: ¡Últimas 3 piezas!")).toBeVisible();
    await expect(ficha.getByText(mxn(PRECIO_BASE), { exact: true })).toBeVisible();
    await expect(agregar).toBeEnabled();

    await elegirTalla(clienta, "Mediana");
    await sinPiezas();

    await elegirTalla(clienta, "Grande");
    await expect(clienta.getByText("Disponibilidad: ¡Última pieza!")).toBeVisible();
    await expect(ficha.getByText(mxn(450), { exact: true })).toBeVisible();
    // Una sola pieza: el «+» no pasa de 1.
    await expect(mas).toBeDisabled();
    await agregar.click();
    await expect(clienta.getByText("¡Agregado al carrito!")).toBeVisible();

    // ——— 3. Compra la «Grande» ———
    await ir(clienta, "/checkout");
    await expect(clienta.getByText(/Grande/).first()).toBeVisible();
    const confirmar = await llenarCheckout(clienta, { email: correoSimulacion("h6-tallas") });
    await confirmar.click();
    const numero = await numeroAlConfirmar(clienta);
    const pedido = await pedidoEnBase(numero);

    // El renglón es la «Grande» a su precio; la reserva sube solo en ella.
    const renglones = await consultaPg<{ variante_id: string; variante_desc: string; precio: number; cantidad: number }>(
      `select variante_id, variante_desc, precio_unitario::float8 as precio, cantidad
         from public.pedido_items where pedido_id = $1`,
      [pedido.id],
    );
    expect(renglones).toEqual([{ variante_id: id.Grande, variante_desc: "Grande", precio: 450, cantidad: 1 }]);
    expect(await inventarioDe(id.Grande)).toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await inventarioDe(id.Chica)).toEqual({ stock_actual: 3, stock_reservado: 0 });
    expect(await inventarioDe(id.Mediana)).toEqual({ stock_actual: 0, stock_reservado: 0 });

    // La ficha ya no ofrece la «Grande» y la «Chica» sigue con sus 3 piezas.
    await ir(clienta, `/producto/${slug}`);
    await hidratado(elegir);
    await elegirTalla(clienta, "Grande");
    await sinPiezas();
    await elegirTalla(clienta, "Chica");
    await expect(clienta.getByText("Disponibilidad: ¡Últimas 3 piezas!")).toBeVisible();
    await expect(agregar).toBeEnabled();
    await contexto.close();

    // ——— 4. El panel muestra la variante en el detalle del pedido ———
    await ir(page, `/panel/pedidos/${pedido.id}`);
    const articulos = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Artículos del pedido" }) });
    const renglon = articulos.getByRole("listitem").filter({ hasText: nombre });
    await expect(renglon).toHaveCount(1);
    await expect(renglon.getByText("Grande", { exact: true })).toBeVisible();
    await expect(renglon.getByText("×1", { exact: true })).toBeVisible();
    await expect(renglon.getByText(mxn(450), { exact: true })).toBeVisible();
    await expect(articulos).not.toContainText("Chica");
    await expect(articulos).not.toContainText("Mediana");
  });
});

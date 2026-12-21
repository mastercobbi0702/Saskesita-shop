/**
 * B7-bis T7 · El catálogo del panel, de la pantalla a la base (área 6 de la matriz y su barrido):
 *  - P8/4 y P8/11 · alta por el editor de un producto con dos variantes de precio y stock distintos
 *    y su ficha técnica: así quedan en la base y así las enseña la ficha de la tienda web.
 *  - P8/9 · una foto de más de 5 MB se rechaza en la pantalla, y el bucket también la rechaza.
 *  - P9/4 · el inventario buscado resalta como «Bajo» solo las variantes con 3 piezas o menos, y el
 *    aviso de arriba cuenta las de toda la base.
 *  - P10/3 y P10/5 · categorías: un slug repetido no se guarda; borrar una con productos los deja
 *    sin categoría.
 *  - P11/3, P11/5 y PANT-PANEL/6 · series y fabricantes: el cambio de slug confirmado, editar un
 *    fabricante, ocultar una serie y borrarla con productos.
 *  - P13/4 · un cupón con un código que ya existe no se guarda.
 * Proyecto `dinero` con la sesión de la administradora (auth.setup). Todo lleva la MARCA; las
 * categorías van ocultas y al final (orden 999) para no salir en el menú de las otras pruebas.
 * También corre con la tienda encendida (`TIENDA_ENCENDIDA=1`).
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin, crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { agregarVariante } from "./helpers/fila";
import { ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";
import { pesos } from "../src/lib/formato";

test.use({ storageState: ESTADO_SESION });

const LIMITE_FOTO = 5 * 1024 * 1024; // el del editor y el del bucket `productos`

/** El contenido de la pantalla (mientras llega por partes, Next guarda una copia oculta fuera de él). */
const contenido = (page: Page) => page.locator("#contenido");

/** El renglón de una tabla del panel por el texto exacto de una de sus celdas. */
const renglon = (page: Page, celda: string) =>
  contenido(page).getByRole("row").filter({ has: page.getByRole("cell", { name: celda, exact: true }) });

/** La ficha de alta y edición de un gestor (categorías, series, fabricantes, cupones). */
const fichaCon = (page: Page, boton: string) =>
  contenido(page).locator("section").filter({ has: page.getByRole("button", { name: boton }) });

const dialogo = (page: Page) => page.locator("dialog[data-confirmacion][open]");

async function insertarUno(sql: string, valores: unknown[]): Promise<string> {
  return (await consultaPg<{ id: string }>(`${sql} returning id`, valores))[0].id;
}

test.describe("E2E · B7-bis T7: el catálogo del panel de la pantalla a la base", () => {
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
    await admin().storage.from("productos").remove([`${MARCA}/control.png`]);
    await limpiarTodo();
  });

  test("alta con dos variantes de precio y stock distintos y su ficha técnica: así quedan en la base y en la ficha (P8/4, P8/11)", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const nombre = `${MARCA} Playera de dos tallas`;
    const slug = `${MARCA}-dos-tallas`;

    await ir(page, "/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(nombre);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("300");
    await page.getByLabel("Estado").selectOption("activo");
    await page.getByLabel("País de origen").fill("Japón");
    await subirFotoDePrueba(page);

    // Dos variantes: S con 2 piezas al precio base; M con 5 piezas a $380.
    const variantes = page.locator("section").filter({ has: page.getByRole("heading", { name: "Variantes" }) });
    await variantes.getByRole("button", { name: "+ Agregar variante" }).click();
    const filas = variantes.locator("tbody tr");
    await expect(filas).toHaveCount(2);
    for (const [i, talla, stock, precio] of [
      [0, "S", 2, null],
      [1, "M", 5, 380],
    ] as const) {
      const fila = filas.nth(i);
      await fila.getByPlaceholder("—").first().fill(talla);
      await fila.getByPlaceholder("SKU").fill(`${slug}-${talla.toLowerCase()}`);
      await fila.getByLabel("Stock").fill(String(stock));
      if (precio != null) await fila.getByPlaceholder("Base").fill(String(precio));
    }

    // Ficha técnica: dos atributos libres.
    const fichaTecnica = page.locator("section").filter({ has: page.getByRole("heading", { name: "Ficha técnica" }) });
    for (const [etiqueta, valor] of [
      ["Incluye", "Base y caja original"],
      ["Medidas", "30 × 20 cm"],
    ]) {
      await fichaTecnica.getByRole("button", { name: "+ Agregar atributo" }).click();
      await fichaTecnica.getByLabel("Etiqueta del atributo").last().fill(etiqueta);
      await fichaTecnica.getByLabel("Valor del atributo").last().fill(valor);
    }

    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos", { timeout: 20_000 });

    // La base: el producto con su ficha técnica y sus dos variantes, cada una con su precio y su stock.
    const [producto] = await consultaPg<{ precio: number; atributos: unknown; fotos: number; pais: string }>(
      `select precio_base::float8 as precio, atributos, cardinality(imagenes)::int as fotos, pais_origen as pais
         from public.productos where slug = $1`,
      [slug],
    );
    expect(producto).toEqual({
      precio: 300,
      atributos: [
        { etiqueta: "Incluye", valor: "Base y caja original" },
        { etiqueta: "Medidas", valor: "30 × 20 cm" },
      ],
      fotos: 1,
      pais: "Japón",
    });
    const enBase = await consultaPg<{ talla: string; sku: string; precio: number | null; stock: number }>(
      `select v.talla, v.sku, v.precio_override::float8 as precio, i.stock_actual as stock
         from public.variantes v join public.inventario i on i.variante_id = v.id
         join public.productos p on p.id = v.producto_id
        where p.slug = $1 and v.activo order by v.talla`,
      [slug],
    );
    expect(enBase).toEqual([
      { talla: "M", sku: `${slug}-m`, precio: 380, stock: 5 },
      { talla: "S", sku: `${slug}-s`, precio: null, stock: 2 },
    ]);

    // La ficha de la tienda web: cada talla con su precio y sus piezas.
    await ir(page, `/producto/${slug}`);
    await expect(page.getByRole("heading", { level: 1, name: nombre })).toBeVisible();
    const seleccion = page.locator("div").filter({ has: page.getByRole("group", { name: "Talla" }) }).last();
    await expect(seleccion).toContainText("Elige una opción");
    await page.getByRole("radio", { name: "S", exact: true }).check({ force: true });
    await expect(seleccion).toContainText(pesos(300));
    await expect(seleccion).toContainText("¡Últimas 2 piezas!");
    await page.getByRole("radio", { name: "M", exact: true }).check({ force: true });
    await expect(seleccion).toContainText(pesos(380));
    await expect(seleccion).not.toContainText(pesos(300));
    await expect(seleccion).toContainText("5 piezas");

    // Y la ficha técnica capturada, en «Especificaciones».
    const especificaciones = page.getByRole("region", { name: "Especificaciones" });
    const dato = (etiqueta: string) =>
      especificaciones.locator("div").filter({ has: page.locator("dt", { hasText: etiqueta }) }).locator("dd");
    await expect(dato("Incluye")).toHaveText("Base y caja original");
    await expect(dato("Medidas")).toHaveText("30 × 20 cm");
    await expect(dato("País de origen")).toHaveText("Japón");
  });

  test("una foto de más de 5 MB se rechaza en el editor y en el bucket (P8/9)", async ({ page }) => {
    await ir(page, "/panel/productos/nuevo");
    await page
      .locator('input[type="file"][accept="image/*"]')
      .setInputFiles({ name: "foto-grande.png", mimeType: "image/png", buffer: Buffer.alloc(LIMITE_FOTO + 1) });
    await expect(contenido(page).getByRole("alert").filter({ hasText: "supera el límite" })).toHaveText(
      '"foto-grande.png" supera el límite de 5 MB.',
    );
    await expect(page.getByRole("img", { name: "Imagen del producto" })).toHaveCount(0);

    // Aunque alguien se salte la pantalla, el bucket no la acepta (con la misma sesión, una chica sí).
    const bucket = jefa.sb.storage.from("productos");
    const chica = await bucket.upload(`${MARCA}/control.png`, PNG_1X1, { contentType: "image/png" });
    expect(chica.error).toBeNull();
    const grande = await bucket.upload(`${MARCA}/grande.png`, Buffer.alloc(LIMITE_FOTO + 1), { contentType: "image/png" });
    expect(grande.error?.message).toMatch(/maximum allowed size|exceeded/i);
  });

  test("el inventario buscado resalta como «Bajo» solo lo de 3 piezas o menos; el aviso cuenta toda la base (P9/4)", async ({
    page,
  }) => {
    const nombre = `${MARCA} Inventario con bajas`;
    const v = await crearVariante({ precio: 200, stock: 3, nombre }); // U · Rosa
    await agregarVariante(v.productoId, { color: "Rojo", stock: 4 });
    await agregarVariante(v.productoId, { color: "Azul", stock: 0 });

    await ir(page, "/panel/inventario");
    const buscador = contenido(page).getByRole("search");
    await buscador.getByLabel("Buscar por nombre o SKU").fill(nombre);
    await buscador.getByRole("button", { name: "Buscar" }).click();
    await expect(page).toHaveURL(/\/panel\/inventario\?q=/);
    const renglones = contenido(page).getByRole("listitem").filter({ has: page.getByText("Stock", { exact: true }) });
    await expect(renglones).toHaveCount(3);
    for (const [color, stock, bajo] of [
      ["Rosa", 3, true],
      ["Rojo", 4, false],
      ["Azul", 0, true],
    ] as const) {
      const r = renglones.filter({ hasText: `U · ${color}` });
      // El número grande de «Stock» (el segundo es el del ajuste rápido, que arranca igual).
      await expect(r.getByText(String(stock), { exact: true }).first()).toBeVisible();
      await expect(r.getByText("Bajo", { exact: true })).toHaveCount(bajo ? 1 : 0);
    }

    // El aviso de arriba es el de toda la base (otras pruebas mueven inventario a la vez: se reintenta).
    await expect(async () => {
      await page.reload();
      const [{ n }] = await consultaPg<{ n: number }>(
        "select count(*)::int as n from public.inventario where stock_actual <= 3",
      );
      await expect(
        contenido(page).getByText(new RegExp(`^⚠ ${n} variante\\(s\\) con stock bajo \\(≤ 3\\) en\\s+todo el inventario\\.$`)),
      ).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
  });

  test("categorías: un slug repetido no se guarda (P10/3)", async ({ page }) => {
    const slug = `${MARCA}-cat-repetida`;
    await consultaPg("insert into public.categorias (nombre, slug, activo, orden) values ($1, $2, false, 999)", [
      `${MARCA} Categoría original`,
      slug,
    ]);
    await ir(page, "/panel/categorias");
    const ficha = fichaCon(page, "Crear categoría");
    await ficha.getByLabel("Nombre", { exact: true }).fill(`${MARCA} Categoría nueva`);
    await ficha.getByLabel("Slug (URL)").fill(slug);
    await ficha.getByLabel("Orden").fill("999");
    await ficha.getByLabel("Categoría activa (visible en el catálogo)").uncheck();
    await ficha.getByRole("button", { name: "Crear categoría" }).click();
    await expect(ficha.getByRole("alert")).toHaveText(`Ya existe una categoría con el slug "${slug}".`);
    const filas = await consultaPg<{ nombre: string }>("select nombre from public.categorias where slug = $1", [slug]);
    expect(filas).toEqual([{ nombre: `${MARCA} Categoría original` }]);
  });

  test("categorías: borrar una con productos avisa cuántos y los deja sin categoría, sin borrarlos (P10/5)", async ({
    page,
  }) => {
    const nombre = `${MARCA} Categoría por borrar`;
    const categoriaId = await insertarUno(
      "insert into public.categorias (nombre, slug, activo, orden) values ($1, $2, false, 999)",
      [nombre, `${MARCA}-cat-borrar`],
    );
    const v = await crearVariante({ precio: 250, categoriaId });

    await ir(page, "/panel/categorias");
    const fila = renglon(page, nombre);
    await fila.getByRole("button", { name: "Borrar" }).click();
    await expect(dialogo(page)).toContainText(
      `"${nombre}" tiene 1 producto(s). Si la borras, esos productos quedarán SIN categoría (no se eliminan). ¿Continuar?`,
    );
    await dialogo(page).locator("[data-confirmar]").click();
    await expect(fila).toHaveCount(0);
    expect(await consultaPg("select 1 from public.categorias where id = $1", [categoriaId])).toHaveLength(0);
    expect(
      await consultaPg<{ categoria: string | null }>("select categoria_id as categoria from public.productos where id = $1", [
        v.productoId,
      ]),
    ).toEqual([{ categoria: null }]);
  });

  test("series y fabricantes: el slug nuevo de una serie con productos se confirma y se guarda; un fabricante se edita (P11/3)", async ({
    page,
  }) => {
    const nombre = `${MARCA} Serie con enlace`;
    const serieId = await insertarUno("insert into public.franquicias (nombre, slug) values ($1, $2)", [
      nombre,
      `${MARCA}-serie-enlace`,
    ]);
    const v = await crearVariante({ precio: 300, franquiciaId: serieId });

    await ir(page, "/panel/series");
    await renglon(page, nombre).getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Slug (URL)").fill(`${MARCA}-serie-enlace-nuevo`);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(dialogo(page)).toContainText(
      `«${nombre}» tiene 1 producto(s): el enlace anterior dejará de mostrar productos. ¿Continuar?`,
    );
    await dialogo(page).locator("[data-confirmar]").click();
    await expect
      .poll(async () => (await consultaPg<{ slug: string }>("select slug from public.franquicias where id = $1", [serieId]))[0].slug)
      .toBe(`${MARCA}-serie-enlace-nuevo`);
    await expect(renglon(page, `${MARCA}-serie-enlace-nuevo`)).toHaveCount(1);
    // El producto sigue en la serie: solo cambió el enlace.
    expect(
      await consultaPg<{ serie: string }>("select franquicia_id as serie from public.productos where id = $1", [v.productoId]),
    ).toEqual([{ serie: serieId }]);

    const fabricanteId = await insertarUno("insert into public.fabricantes (nombre, slug) values ($1, $2)", [
      `${MARCA} Fabricante editable`,
      `${MARCA}-fab-editable`,
    ]);
    await ir(page, "/panel/fabricantes");
    await renglon(page, `${MARCA} Fabricante editable`).getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Nombre", { exact: true }).fill(`${MARCA} Fabricante editado`);
    await page.getByLabel("Otros nombres").fill("Fabricante E");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(renglon(page, `${MARCA} Fabricante editado`)).toHaveCount(1);
    expect(
      await consultaPg<{ nombre: string; slug: string; alias: string[] }>(
        "select nombre, slug, alias from public.fabricantes where id = $1",
        [fabricanteId],
      ),
    ).toEqual([{ nombre: `${MARCA} Fabricante editado`, slug: `${MARCA}-fab-editable`, alias: ["Fabricante E"] }]);
  });

  test("series: ocultar una y borrarla con productos los deja sin serie, sin borrarlos (P11/5, PANT-PANEL/6)", async ({
    page,
  }) => {
    const nombre = `${MARCA} Serie por retirar`;
    const serieId = await insertarUno("insert into public.franquicias (nombre, slug) values ($1, $2)", [
      nombre,
      `${MARCA}-serie-retirar`,
    ]);
    const v = await crearVariante({ precio: 320, franquiciaId: serieId });

    await ir(page, "/panel/series");
    await renglon(page, nombre).getByRole("button", { name: "Editar" }).click();
    await page.getByLabel("Serie activa (visible en la tienda web)").uncheck();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect
      .poll(async () => (await consultaPg<{ activo: boolean }>("select activo from public.franquicias where id = $1", [serieId]))[0].activo)
      .toBe(false);
    await expect(renglon(page, nombre).getByText("Oculta", { exact: true })).toBeVisible();

    await renglon(page, nombre).getByRole("button", { name: "Borrar" }).click();
    await expect(dialogo(page)).toContainText(
      `Si borras «${nombre}», se quitará de 1 producto(s). Los productos no se borran. ¿Continuar?`,
    );
    await dialogo(page).locator("[data-confirmar]").click();
    await expect(renglon(page, nombre)).toHaveCount(0);
    expect(await consultaPg("select 1 from public.franquicias where id = $1", [serieId])).toHaveLength(0);
    expect(
      await consultaPg<{ serie: string | null }>("select franquicia_id as serie from public.productos where id = $1", [
        v.productoId,
      ]),
    ).toEqual([{ serie: null }]);
  });

  test("cupones: un código que ya existe no se guarda (P13/4)", async ({ page }) => {
    const codigo = `${MARCA}-REPETIDO`.toUpperCase();
    await consultaPg(
      `insert into public.cupones (codigo, tipo, valor, activo, minimo_compra, usos_maximos, usos_actuales)
       values ($1, 'porcentaje', 10, false, 0, null, 0)`,
      [codigo],
    );
    await ir(page, "/panel/cupones");
    const ficha = fichaCon(page, "Crear cupón");
    // Escrito en minúsculas: la pantalla lo pasa a mayúsculas, como lo guarda la base.
    await ficha.getByLabel("Código").fill(codigo.toLowerCase());
    await expect(ficha.getByLabel("Código")).toHaveValue(codigo);
    await ficha.getByLabel(/^Valor/).fill("15");
    await ficha.getByLabel("Cupón activo (canjeable)").uncheck();
    await ficha.getByRole("button", { name: "Crear cupón" }).click();
    await expect(ficha.getByRole("alert")).toHaveText(`Ya existe un cupón con el código "${codigo}".`);
    expect(
      await consultaPg<{ valor: number }>("select valor::float8 as valor from public.cupones where upper(codigo) = $1", [codigo]),
    ).toEqual([{ valor: 10 }]);
  });
});

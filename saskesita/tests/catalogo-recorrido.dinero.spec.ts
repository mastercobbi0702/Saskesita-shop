/**
 * B7-bis T3 · El catálogo y la ficha en pantalla, con lo que siembra la prueba (área 2 de la matriz):
 *  - CAT-03/7 · categoría y serie juntas con su conteo por opción (facetas disyuntivas) y
 *    «Ver todas (n)» cuando una dimensión pasa de 8 opciones.
 *  - CAT-03/10 · «Más recientes» por omisión, con lo más nuevo primero.
 *  - CAT-03/13 · un enlace viejo a una página que ya no existe: el mensaje y «Ir a la última página».
 *  - CAT-04/4 · la búsqueda parcial con su aviso y la frase exacta entre comillas.
 *  - CAT-05/2 · la miniatura de escritorio cambia la foto principal; el zoom en el celular se cierra
 *    con «Cerrar».
 *  - CAT-05/6 · una variante agotada junto a otra con piezas (tienda apagada; encendida, en
 *    avisame-catalogo.encendido.spec.ts).
 *  - CAT-05/7 · la cantidad arranca en 1 y el «+» se detiene en las piezas.
 *  - CAT-05/14, CAT-09/4 y CAT-09/5 · un producto en borrador o inactivo da 404 por su dirección; el
 *    que la dueña desactiva en el editor, también, y sale del sitemap; con foto, comparte su foto.
 *  - CAT-03/15 y CAT-05/12 (candado de la configuración EXCLUSIVO) · si la base falla, el catálogo
 *    pinta el error y no guarda una página vacía; los relacionados (sin serie, con serie y el
 *    relleno de la categoría) y su error, que oculta solo esa sección.
 *
 * Para que la base falle a propósito, una transacción toma `comprobantes` en ACCESS EXCLUSIVE:
 * `buscar_catalogo` la lee (cupo de las preventas, vía `preventa_resumen`) en cuanto hay una preventa
 * con cupo, y la ficha no. La lectura anónima se corta a los 3 s (statement_timeout de `anon`).
 * Con el candado exclusivo ninguna otra prueba corre mientras tanto.
 * Lo sembrado va con la MARCA (la limpieza lo borra); las búsquedas y los filtros son únicos.
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, enTransaccion } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

const FOTOS = ["/stickers/saskesita-04.png", "/stickers/saskesita-05.png", "/stickers/saskesita-06.png"];

/** Una serie de la prueba (slug con la MARCA: la limpieza la borra). */
async function serie(nombre: string, sufijo: string) {
  const slug = `${MARCA}-${sufijo}`;
  const { data, error } = await admin().from("franquicias").insert({ nombre, slug }).select("id").single();
  expect(error).toBeNull();
  return { id: data!.id as string, nombre, slug };
}

async function categoriaId(slug: string): Promise<string> {
  const [fila] = await consultaPg<{ id: string }>("select id from public.categorias where slug = $1", [slug]);
  return fila.id;
}

const slugDe = async (productoId: string) =>
  (await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [productoId]))[0].slug;

/** Fecha de alta `minutos` atrás: fija el orden de «Más recientes» sin depender del reloj. */
const altaHace = (productoId: string, minutos: number) =>
  consultaPg("update public.productos set creado_en = now() - make_interval(mins => $2) where id = $1", [
    productoId,
    minutos,
  ]);

/** Una preventa con cupo: hace que `buscar_catalogo` lea el cupo (y, con él, `comprobantes`). */
async function preventaConCupo(): Promise<void> {
  const v = await crearVariante({ nombre: `${MARCA} Preventa Con Cupo`, precio: 700, esPreventa: true });
  await consultaPg("update public.productos set preventa_cupo = 5 where id = $1", [v.productoId]);
}

/** Nombres de las tarjetas de la rejilla, en orden. */
const tarjetas = (donde: Page | Locator) => donde.locator('a[href^="/producto/"] h3');
const estadoCatalogo = (page: Page) => page.locator('main p[role="status"]');

/** Una opción de un grupo de filtros (su nombre y, aparte, su conteo). */
const opcion = (grupo: Locator, nombre: string) =>
  grupo.getByRole("link", { name: new RegExp(`^${nombre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) });
async function conteo(grupo: Locator, nombre: string, n: number): Promise<void> {
  await expect(opcion(grupo, nombre).locator(":scope > span").nth(1), nombre).toHaveText(String(n));
}

/** ¿Qué fichas trae el sitemap? Es ISR (60 s, etiquetas `config`, `catalogo` y `productos`). */
async function enSitemap(request: APIRequestContext, slug: string): Promise<boolean> {
  const respuesta = await request.get("/sitemap.xml");
  expect(respuesta.status()).toBe(200);
  return (await respuesta.text()).includes(`/producto/${slug}</loc>`);
}

test.describe("E2E · el catálogo y la ficha con lo sembrado (B7-bis T3)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("categoría y serie juntas, con su conteo y «Ver todas (n)» (CAT-03/7)", async ({ page }) => {
    test.setTimeout(90_000);
    const [figuras, peluches] = await Promise.all([categoriaId("figuras"), categoriaId("peluches")]);
    const series = await Promise.all(
      Array.from({ length: 9 }, (_, i) => serie(`${MARCA} Serie F${i + 1}`, `sf${i + 1}`)),
    );
    const [, pelucheA, pelucheB] = await Promise.all([
      Promise.all(
        series.map((s, i) =>
          crearVariante({ nombre: `${MARCA} Facetas F${i + 1}`, precio: 200, categoriaId: figuras, franquiciaId: s.id }),
        ),
      ),
      crearVariante({ nombre: `${MARCA} Facetas Peluche A`, precio: 200, categoriaId: peluches, franquiciaId: series[0].id }),
      crearVariante({ nombre: `${MARCA} Facetas Peluche B`, precio: 200, categoriaId: peluches, franquiciaId: series[0].id }),
    ]);
    // Mismo puntaje de búsqueda: desempata la fecha de alta (B, la más nueva, primero).
    await altaHace(pelucheA.productoId, 2);
    await altaHace(pelucheB.productoId, 1);

    await page.goto(`/catalogo?q=${encodeURIComponent(`${MARCA} facetas`)}`);
    const filtros = page.getByRole("complementary", { name: "Filtros" });
    const categoria = filtros.getByRole("group", { name: "Categoría" });
    const serieGrupo = filtros.getByRole("group", { name: "Serie" });
    await expect(estadoCatalogo(page)).toHaveText("11 productos");
    await conteo(categoria, "Figuras coleccionables", 9);
    await conteo(categoria, "Peluches", 2);
    await expect(categoria.getByRole("link")).toHaveCount(2);
    // Nueve series: 8 a la vista y la novena dentro de «Ver todas (9)».
    await conteo(serieGrupo, series[0].nombre, 3);
    for (const s of series.slice(1, 8)) await conteo(serieGrupo, s.nombre, 1);
    const verTodas = serieGrupo.getByText("Ver todas (9)", { exact: true });
    await expect(verTodas).toBeVisible();
    await expect(opcion(serieGrupo, series[8].nombre)).toBeHidden();
    await verTodas.click();
    await expect(opcion(serieGrupo, series[8].nombre)).toBeVisible();
    await conteo(serieGrupo, series[8].nombre, 1);

    // Categoría «Peluches»: la serie cuenta solo peluches; la categoría sigue contando todas.
    await opcion(categoria, "Peluches").click();
    await expect(page).toHaveURL(/[?&]categoria=peluches(&|$)/);
    await expect(estadoCatalogo(page)).toHaveText("2 productos");
    await expect(opcion(categoria, "Peluches")).toHaveAttribute("aria-current", "true");
    await conteo(categoria, "Figuras coleccionables", 9);
    await expect(serieGrupo.getByRole("link")).toHaveCount(1);
    await conteo(serieGrupo, series[0].nombre, 2);
    await expect(serieGrupo.getByText(/^Ver todas/)).toHaveCount(0);

    // Más la serie F1: las dos dimensiones a la vez, y la categoría cuenta dentro de la serie.
    await opcion(serieGrupo, series[0].nombre).click();
    await expect(page).toHaveURL(new RegExp(`[?&]franquicia=${series[0].slug}(&|$)`));
    await expect(page).toHaveURL(/[?&]categoria=peluches(&|$)/);
    await expect(estadoCatalogo(page)).toHaveText("2 productos");
    await conteo(categoria, "Figuras coleccionables", 1);
    await conteo(categoria, "Peluches", 2);
    await expect(tarjetas(page.locator("main"))).toHaveText([`${MARCA} Facetas Peluche B`, `${MARCA} Facetas Peluche A`]);

    // Cambiar de categoría conserva la serie.
    await opcion(categoria, "Figuras coleccionables").click();
    await expect(page).toHaveURL(/[?&]categoria=figuras(&|$)/);
    await expect(page).toHaveURL(new RegExp(`[?&]franquicia=${series[0].slug}(&|$)`));
    await expect(estadoCatalogo(page)).toHaveText("1 producto");
    await expect(tarjetas(page.locator("main"))).toHaveText([`${MARCA} Facetas F1`]);
  });

  test("«Más recientes» por omisión pone lo más nuevo primero, y una página vieja lleva a la última (CAT-03/10, CAT-03/13)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const s = await serie(`${MARCA} Serie Recientes`, "srec");
    const nombre = (n: number) => `${MARCA} Recientes ${String(n).padStart(2, "0")}`;
    const ids = await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        crearVariante({ nombre: nombre(i + 1), precio: 180, franquiciaId: s.id }).then((v) => v.productoId),
      ),
    );
    // La 01 es la más nueva y la 25 la más vieja, sin importar el orden en que se insertaron.
    await Promise.all(ids.map((id, i) => altaHace(id, i + 1)));

    await page.goto(`/catalogo?franquicia=${s.slug}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(s.nombre);
    await expect(
      page.getByRole("complementary", { name: "Filtros" }).getByRole("link", { name: "Más recientes" }),
    ).toHaveAttribute("aria-current", "true");
    await expect(estadoCatalogo(page)).toHaveText("25 productos · página 1 de 2");
    await expect(tarjetas(page.locator("main"))).toHaveText(Array.from({ length: 24 }, (_, i) => nombre(i + 1)));

    // Un enlace viejo a la página 9: el mensaje, sin tarjetas, y el enlace a la última (la 2).
    await page.goto(`/catalogo?franquicia=${s.slug}&pagina=9`);
    await expect(page.locator("main").getByText("Esta página ya no existe.", { exact: true })).toBeVisible();
    await expect(estadoCatalogo(page)).toHaveText("25 productos");
    await expect(tarjetas(page.locator("main"))).toHaveCount(0);
    await page.getByRole("link", { name: "Ir a la última página (2)" }).click();
    await expect(page).toHaveURL(/[?&]pagina=2(&|$)/);
    await expect(estadoCatalogo(page)).toHaveText("25 productos · página 2 de 2");
    await expect(tarjetas(page.locator("main"))).toHaveText([nombre(25)]);
  });

  test("la búsqueda parcial avisa y la frase entre comillas es exacta (CAT-04/4)", async ({ page }) => {
    const exacta = `${MARCA} Kokeshi Parcial`;
    const revuelta = `${MARCA} Parcial Kokeshi`;
    await altaHace((await crearVariante({ nombre: exacta, precio: 260 })).productoId, 2);
    await altaHace((await crearVariante({ nombre: revuelta, precio: 260 })).productoId, 1);
    const AVISO = "Mostramos productos que coinciden con parte de tu búsqueda.";
    const main = page.locator("main");

    // Todas las palabras: las dos, sin aviso.
    await page.goto(`/catalogo?q=${encodeURIComponent(`${MARCA} kokeshi parcial`)}`);
    await expect(tarjetas(main)).toHaveText([revuelta, exacta]);
    await expect(main.getByText(AVISO)).toHaveCount(0);

    // Una palabra que no está en ninguna: las dos por coincidencia parcial, con el aviso.
    await page.goto(`/catalogo?q=${encodeURIComponent(`${MARCA} kokeshi parcial zzqx`)}`);
    await expect(main.getByText(AVISO, { exact: true })).toBeVisible();
    await expect(tarjetas(main)).toHaveCount(2);
    await expect(estadoCatalogo(page)).toHaveText("2 productos");

    // Entre comillas: solo la que trae la frase tal cual, sin aviso.
    await page.goto(`/catalogo?q=${encodeURIComponent(`"${MARCA} kokeshi parcial"`)}`);
    await expect(estadoCatalogo(page)).toHaveText("1 producto");
    await expect(tarjetas(main)).toHaveText([exacta]);
    await expect(main.getByText(AVISO)).toHaveCount(0);
  });

  test("escritorio: tocar una miniatura cambia la foto principal (CAT-05/2)", async ({ page }) => {
    const v = await crearVariante({ precio: 520 });
    await consultaPg("update public.productos set imagenes = $2 where id = $1", [v.productoId, FOTOS]);
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    const miniaturas = page.getByRole("navigation", { name: "Miniaturas" });
    await expect(page.locator("#foto-1")).toBeInViewport();
    await expect(page.locator("#foto-2")).not.toBeInViewport({ ratio: 0.1 });

    await miniaturas.getByRole("link", { name: "Ver foto 2" }).click();
    await expect(page).toHaveURL(/#foto-2$/);
    await expect(page.locator("#foto-2")).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator("#foto-1")).not.toBeInViewport({ ratio: 0.1 });

    await miniaturas.getByRole("link", { name: "Ver foto 3" }).click();
    await expect(page).toHaveURL(/#foto-3$/);
    await expect(page.locator("#foto-3")).toBeInViewport({ ratio: 0.9 });
    await expect(page.locator("#foto-2")).not.toBeInViewport({ ratio: 0.1 });
  });

  test.describe("celular", () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test("el zoom abre al tocar la foto, sin lupa, y «Cerrar» lo cierra (CAT-05/2)", async ({ page }) => {
      const v = await crearVariante({ precio: 520 });
      await consultaPg("update public.productos set imagenes = $2 where id = $1", [v.productoId, FOTOS]);
      const [{ nombre }] = await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [
        v.productoId,
      ]);
      await page.goto(`/producto/${await slugDe(v.productoId)}`);
      const galeria = page.getByRole("group", { name: `Fotos de ${nombre}` });
      await galeria.getByRole("button", { name: "Ampliar foto 1" }).tap();
      const zoom = page.getByRole("dialog", { name: `${nombre} · foto 1` });
      await expect(zoom).toBeVisible();
      // Con el dedo no hay lupa (es del cursor): se pellizca con el zoom del navegador.
      await zoom.locator("img").tap();
      await expect(zoom.locator("img")).toHaveCSS("transform", "none");
      await zoom.getByRole("button", { name: "Cerrar" }).tap();
      await expect(page.locator("[data-zoom-foto]")).toHaveCount(0);
      await expect(galeria.getByRole("button", { name: "Ampliar foto 1" })).toBeFocused();
    });
  });

  test("tienda apagada: la variante agotada dice «Agotado» y la que tiene piezas, «Agregar al carrito» (CAT-05/6)", async ({
    page,
  }) => {
    test.skip(
      TIENDA_ENCENDIDA,
      "Solo con la tienda apagada. Encendida, la agotada ofrece «Avísame cuando vuelva»: avisame-catalogo.encendido.spec.ts.",
    );
    const u = await crearVariante({ precio: 350, stock: 0 });
    const { data: l, error } = await admin()
      .from("variantes")
      .insert({ producto_id: u.productoId, talla: "L", color: "Rosa", sku: `${MARCA}-mixta-l-sku`, activo: true })
      .select("id")
      .single();
    if (error || !l) throw new Error(`variante L: ${error?.message}`);
    await admin().from("inventario").insert({ variante_id: l.id, stock_actual: 3, stock_reservado: 0 });

    await page.goto(`/producto/${await slugDe(u.productoId)}`);
    const agotado = page.getByRole("button", { name: "Agotado" });
    const agregar = page.getByRole("button", { name: "Agregar al carrito" });
    for (const [talla, conPiezas] of [
      ["U", false],
      ["L", true],
      ["U", false],
    ] as const) {
      await page.locator("label").filter({ hasText: new RegExp(`^${talla}$`) }).click();
      await expect(page.getByRole("radio", { name: talla })).toBeChecked();
      if (conPiezas) {
        await expect(agregar).toBeEnabled();
        await expect(agotado).toHaveCount(0);
        await expect(page.getByText("Disponibilidad: ¡Últimas 3 piezas!")).toBeVisible();
      } else {
        await expect(agotado).toBeDisabled();
        await expect(agregar).toHaveCount(0);
        await expect(page.getByText("Disponibilidad: Agotado")).toBeVisible();
      }
      await expect(page.getByRole("form", { name: "Avísame cuando vuelva" })).toHaveCount(0);
    }
  });

  test("la cantidad arranca en 1 y el «+» se detiene en las piezas que hay (CAT-05/7)", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 2 });
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    const menos = page.getByRole("button", { name: "Quitar una unidad" });
    const mas = page.getByRole("button", { name: "Agregar una unidad" });
    const cantidad = mas.locator("xpath=preceding-sibling::span[1]");
    await expect(cantidad).toHaveText("1");
    await expect(menos).toBeDisabled();
    await expect(mas).toBeEnabled();
    await mas.click();
    await expect(cantidad).toHaveText("2");
    await expect(mas).toBeDisabled();
    await expect(menos).toBeEnabled();
    await mas.click({ force: true });
    await expect(cantidad).toHaveText("2");
    await menos.click();
    await expect(cantidad).toHaveText("1");
    await expect(mas).toBeEnabled();
  });

  test("en borrador o inactivo, la ficha da 404 aunque se tenga el enlace (CAT-05/14)", async ({ page }) => {
    for (const estado of ["borrador", "inactivo"] as const) {
      const v = await crearVariante({ precio: 300, estado, nombre: `${MARCA} Ficha ${estado}` });
      const respuesta = await page.goto(`/producto/${await slugDe(v.productoId)}`);
      expect(respuesta?.status(), estado).toBe(404);
      await expect(page.getByRole("heading", { name: "No encontramos esta página" }), estado).toBeVisible();
      await expect(page.getByRole("heading", { level: 1, name: `${MARCA} Ficha ${estado}` })).toHaveCount(0);
    }
  });

  test.describe("con la dueña en el panel", () => {
    test.use({ storageState: ESTADO_SESION });
    test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

    test("comparte su propia foto; desactivada en el editor, su ficha da 404 y sale del sitemap (CAT-09/4, CAT-05/14, CAT-09/5)", async ({
      page,
      request,
    }) => {
      test.setTimeout(240_000);
      const nombre = `${MARCA} Ficha Desactivada`;
      const v = await crearVariante({ precio: 410, nombre });
      await consultaPg("update public.productos set imagenes = $2 where id = $1", [v.productoId, [FOTOS[1]]]);
      const slug = await slugDe(v.productoId);

      // Open Graph: su foto, absoluta, con site_name y locale (sin foto sería la imagen de marca).
      const respuesta = await page.goto(`/producto/${slug}`);
      expect(respuesta?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: nombre })).toBeVisible();
      await expect(page.locator('meta[property="og:image"]')).toHaveCount(1);
      await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
        "content",
        /^https?:\/\/[^/]+\/stickers\/saskesita-05\.png$/,
      );
      await expect(page.locator('meta[property="og:image:alt"]')).toHaveAttribute("content", nombre);
      await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute("content", "Saskesita");
      await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "es_MX");
      await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
        "content",
        new RegExp(`^https?://[^/]+/producto/${slug}$`),
      );
      await expect(page.locator('meta[name="twitter:image"]').first()).toHaveAttribute(
        "content",
        /^https?:\/\/[^/]+\/stickers\/saskesita-05\.png$/,
      );

      // El sitemap la trae (ISR: se espera a que se regenere).
      await expect.poll(() => enSitemap(request, slug), { timeout: 90_000, intervals: [2_000] }).toBe(true);

      // La dueña la desactiva en el editor.
      await page.goto(`/panel/productos/${v.productoId}/editar`);
      await page.waitForLoadState("networkidle");
      await page.getByLabel("Estado", { exact: true }).selectOption("inactivo");
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await page.waitForURL("**/panel/productos", { timeout: 20_000 });
      expect((await consultaPg<{ estado: string }>("select estado from public.productos where id = $1", [v.productoId]))[0].estado).toBe(
        "inactivo",
      );

      // Quien tenía el enlace ya no la abre, y el sitemap la suelta.
      const despues = await page.goto(`/producto/${slug}`);
      expect(despues?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
      await expect.poll(() => enSitemap(request, slug), { timeout: 90_000, intervals: [2_000] }).toBe(false);
    });
  });
});

test.describe("E2E · cuando la base falla (B7-bis T3, candado exclusivo)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  // `comprobantes` bloqueada frena toda búsqueda del catálogo: nadie más corre mientras tanto.
  test.use({ configGlobal: "exclusivo" });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("el catálogo pinta el error, no guarda una página vacía y «Reintentar» trae los productos (CAT-03/15)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const s = await serie(`${MARCA} Serie Falla`, "sfalla");
    const nombre = `${MARCA} Falla Catalogo`;
    await crearVariante({ nombre, precio: 240, franquiciaId: s.id });
    await preventaConCupo();
    // La navegación y los filtros (cacheados) ya leídos: lo único que falla es la búsqueda.
    await page.goto("/catalogo");

    await enTransaccion(async (c) => {
      await c.query("lock table public.comprobantes in access exclusive mode");
      await page.goto(`/catalogo?franquicia=${s.slug}`);
      await expect(page.getByRole("heading", { name: "Ups, ocurrió un error" })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("No pudimos cargar esta sección. Por favor, inténtalo de nuevo en un momento.")).toBeVisible();
      await expect(page.getByRole("link", { name: `Ver producto: ${nombre}` })).toHaveCount(0);
      await expect(page.getByText(/^No encontramos productos/)).toHaveCount(0);
    });

    // La base volvió: «Reintentar» trae la serie con su producto (no una página vacía guardada).
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(page.getByRole("link", { name: `Ver producto: ${nombre}` })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(s.nombre);
    await page.goto(`/catalogo?franquicia=${s.slug}`);
    await expect(estadoCatalogo(page)).toHaveText("1 producto");
    await expect(page.getByRole("link", { name: `Ver producto: ${nombre}` })).toBeVisible();
  });

  test("relacionados: de la categoría sin serie, «Más de {serie}» rellenado con la categoría, y un error oculta solo esa sección (CAT-05/12)", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // Una categoría propia, al final del menú (orden 999): sus relacionados son solo lo sembrado aquí.
    const { data: cat, error } = await admin()
      .from("categorias")
      .insert({ nombre: `${MARCA} Categoría Relacionados`, slug: `${MARCA}-cat-rel`, orden: 999 })
      .select("id")
      .single();
    if (error || !cat) throw new Error(`categoría: ${error?.message}`);
    const s = await serie(`${MARCA} Serie Relacionados`, "srel");
    const n = (x: string) => `${MARCA} Rel ${x}`;
    const sinSerie = await crearVariante({ nombre: n("Sin Serie"), precio: 300, categoriaId: cat.id });
    const q1 = await crearVariante({ nombre: n("Q1"), precio: 300, categoriaId: cat.id });
    const q2 = await crearVariante({ nombre: n("Q2"), precio: 300, categoriaId: cat.id });
    const r1 = await crearVariante({ nombre: n("R1"), precio: 300, franquiciaId: s.id });
    const conSerie = await crearVariante({ nombre: n("Con Serie"), precio: 300, categoriaId: cat.id, franquiciaId: s.id });
    for (const [v, minutos] of [
      [sinSerie, 5],
      [q1, 4],
      [q2, 3],
      [r1, 2],
      [conSerie, 1],
    ] as const) {
      await altaHace(v.productoId, minutos);
    }
    await preventaConCupo();
    const relacionados = (titulo: string) => page.getByRole("region", { name: titulo, exact: true });

    // Con la base fallando, la ficha abre completa y solo faltan los relacionados.
    await enTransaccion(async (c) => {
      await c.query("lock table public.comprobantes in access exclusive mode");
      const r = await page.goto(`/producto/${await slugDe(sinSerie.productoId)}`, { timeout: 30_000 });
      expect(r?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: n("Sin Serie") })).toBeVisible();
      await expect(page.getByRole("button", { name: "Agregar al carrito" })).toBeVisible();
      await expect(page.getByText("También te puede gustar")).toHaveCount(0);
      await expect(relacionados("Productos relacionados")).toHaveCount(0);
    });

    // Sin serie: «Productos relacionados», los de su categoría (lo más nuevo primero).
    await page.reload();
    await expect(relacionados("Productos relacionados")).toBeVisible({ timeout: 20_000 });
    await expect(tarjetas(relacionados("Productos relacionados"))).toHaveText([n("Con Serie"), n("Q2"), n("Q1")]);

    // Con serie: primero la otra de la serie y luego se rellena con la categoría, hasta 4.
    await page.goto(`/producto/${await slugDe(conSerie.productoId)}`);
    const mas = relacionados(`Más de ${s.nombre}`);
    await expect(mas).toBeVisible({ timeout: 20_000 });
    await expect(tarjetas(mas)).toHaveText([n("R1"), n("Q2"), n("Q1"), n("Sin Serie")]);
    await expect(relacionados("Productos relacionados")).toHaveCount(0);
  });
});

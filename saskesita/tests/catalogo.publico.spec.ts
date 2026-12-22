import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

/**
 * Catálogo (`/catalogo`): carga, grilla de tarjetas, imágenes/emoji reales,
 * filtros por URL (categoría, preventa, orden) y estado vacío.
 *
 * OJO con los conteos: comparar "filtrado" contra "sin filtrar" NO es un
 * invariante seguro. Son dos mediciones en momentos distintos y los specs del
 * proyecto `dinero` siembran productos en paralelo; además el catálogo oculta
 * los de contado agotados pero lista SIEMPRE las preventas, así que el conteo
 * filtrado puede salir mayor que el total. Donde se conserva la comparación
 * (categoría) es porque los productos sembrados no llevan categoría y solo
 * pueden inflar el total, nunca el filtrado.
 */
test.describe("Catálogo público (/catalogo)", () => {
  test("carga y muestra el encabezado y la grilla de productos", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();

    const tarjetas = page.locator('main a[href^="/producto/"]');
    await expect(tarjetas.first()).toBeVisible();
    expect(await tarjetas.count()).toBeGreaterThan(0);
  });

  test("las migas de pan llevan de vuelta al inicio", async ({ page }) => {
    await page.goto("/catalogo");
    const inicio = page.getByRole("link", { name: "Inicio", exact: true });
    await expect(inicio).toHaveAttribute("href", "/");
    await inicio.click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("cada tarjeta tiene href válido a /producto/… y CTA visible", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const tarjetas = page.locator('main a[href^="/producto/"]');
    const total = await tarjetas.count();
    expect(total).toBeGreaterThan(0);

    for (let i = 0; i < total; i++) {
      const href = await tarjetas.nth(i).getAttribute("href");
      expect(href).toMatch(/^\/producto\/[a-z0-9-]+$/);
      // CTA "Ver producto" (contado), "Reservar" (preventa) o "Agotado": lo que
      // no se puede comprar también se lista, marcado (Sección 6, Anexo A.4).
      await expect(tarjetas.nth(i)).toContainText(/Ver producto|Reservar|Agotado/);
    }
  });

  test('las tarjetas con poco stock muestran «¡Últimas N piezas!»', async ({
    page,
  }) => {
    // Se busca Totoro: con los productos que siembran las pruebas en paralelo,
    // el seed puede quedar en la página 2 del catálogo (Sección 6 §4.2).
    await page.goto("/catalogo?q=Totoro");

    // El seed incluye productos de contado con stock total ≤ 3 (p. ej.
    // Peluche Totoro con 2 piezas y Figura Scale Rem con 3), así que al menos
    // una tarjeta debe llevar el badge de urgencia.
    const conBadge = page.locator('main a[href^="/producto/"]', {
      hasText: /¡Últimas \d+ piezas!|¡Última pieza!/,
    });
    await expect(conBadge.first()).toBeVisible();

    // El badge es honesto: solo productos de CONTADO lo llevan. Ninguna
    // tarjeta con badge puede ser a la vez preventa (esa lleva su etiqueta).
    const total = await conBadge.count();
    for (let i = 0; i < total; i++) {
      await expect(conBadge.nth(i)).not.toContainText(/Preventa/i);
      // Y su CTA sigue siendo el de contado.
      await expect(conBadge.nth(i)).toContainText("Ver producto");
    }
  });

  test("una tarjeta muestra imagen/emoji visible y navega a su ficha", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const primera = page.locator('main a[href^="/producto/"]').first();
    const href = await primera.getAttribute("href");

    // Si la tarjeta usa foto real, debe estar cargada; si usa emoji, basta verlo.
    const img = primera.locator("img");
    if (await img.count()) {
      // La foto puede ser remota (Supabase Storage) y tardar en cargar; la
      // bajamos a vista y esperamos con reintentos a que termine de cargar,
      // para que la prueba no salga "flaky" si la imagen responde lento.
      await img.first().scrollIntoViewIfNeeded();
      await expect
        .poll(
          () =>
            img
              .first()
              .evaluate(
                (e) =>
                  (e as HTMLImageElement).complete &&
                  (e as HTMLImageElement).naturalWidth > 0,
              ),
          { timeout: 10_000 },
        )
        .toBeTruthy();
    } else {
      await expect(primera).toBeVisible();
    }

    await primera.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("filtrar por categoría (figuras) actualiza título y reduce la grilla", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const total = await page.locator('main a[href^="/producto/"]').count();

    await page.goto("/catalogo?categoria=figuras");
    await expect(page.getByRole("heading", { name: "Figuras" })).toBeVisible();

    const conFiltro = await page.locator('main a[href^="/producto/"]').count();
    expect(conFiltro).toBeGreaterThan(0);
    expect(conFiltro).toBeLessThanOrEqual(total);
  });

  test("clic en el filtro lateral de categoría cambia la URL", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const filtro = page
      .locator('aside a[href^="/catalogo?categoria="]')
      .first();
    const href = await filtro.getAttribute("href");
    await filtro.click();
    await expect(page).toHaveURL(new RegExp("categoria="));
    expect(href).toMatch(/categoria=[a-z0-9-]+/);
  });

  test("filtrar por preventa (?preventa=1) sólo muestra preventas", async ({
    page,
  }) => {
    // NO se compara el conteo filtrado contra el del catálogo sin filtrar: son
    // dos mediciones en momentos distintos, y entre ellas los specs del
    // proyecto `dinero` pueden sembrar preventas —que se listan SIEMPRE, con o
    // sin stock, mientras los de contado agotados se ocultan—, así que el
    // filtrado puede salir mayor que el total. Esa comparación era flaky y no
    // afirmaba nada útil. El invariante de verdad es el del bucle de abajo.
    await page.goto("/catalogo?preventa=1");
    const tarjetas = page.locator('main a[href^="/producto/"]');
    const conFiltro = await tarjetas.count();
    expect(conFiltro).toBeGreaterThan(0);

    // Toda tarjeta visible bajo este filtro debe estar etiquetada como preventa.
    for (let i = 0; i < conFiltro; i++) {
      await expect(tarjetas.nth(i)).toContainText(/Preventa/i);
    }
  });

  test("una categoría inexistente muestra el estado vacío", async ({
    page,
  }) => {
    // Esperamos a que la página termine de renderizar (red en reposo) para que
    // el mensaje de estado vacío no se evalúe mientras aún se hidrata/transiciona.
    await page.goto("/catalogo?categoria=no-existe-xyz", {
      waitUntil: "networkidle",
    });
    await expect(page.locator('main a[href^="/producto/"]')).toHaveCount(0);
    await expect(
      page.getByText("No hay productos que coincidan con estos filtros."),
    ).toBeVisible({ timeout: 10_000 });
  });
});

/**
 * B7 T7 (inv: Catálogo 9) · El enlace «Fabricante» de las Especificaciones de la ficha lleva al
 * catálogo filtrado por ese fabricante, CON sus productos (antes solo se revisaba el href). El
 * filtro de la base lo prueba tests/integracion/buscar-catalogo-fabricante.test.ts. El seed no
 * trae fabricantes: se siembran con la MARCA y se limpian al terminar.
 */
test.describe("Fabricante: de la ficha al catálogo filtrado", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  const FABRICANTE = `${MARCA} Fabricante Enlace`;
  const slugFabricante = `${MARCA}-fab-enlace`;
  const nombres = { uno: `${MARCA} Enlace Uno`, dos: `${MARCA} Enlace Dos`, ajena: `${MARCA} Enlace Ajena` };
  let slugUno = "";

  test.beforeAll(async () => {
    const fab = await admin().from("fabricantes").insert({ nombre: FABRICANTE, slug: slugFabricante }).select("id").single();
    if (fab.error || !fab.data) throw new Error(`fabricante: ${fab.error?.message}`);
    const uno = await crearVariante({ nombre: nombres.uno, precio: 640, fabricanteId: fab.data.id });
    await crearVariante({ nombre: nombres.dos, precio: 720, fabricanteId: fab.data.id });
    await crearVariante({ nombre: nombres.ajena, precio: 640 });
    [{ slug: slugUno }] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [
      uno.productoId,
    ]);
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("el enlace «Fabricante» abre el catálogo de ese fabricante, con sus productos", async ({ page }) => {
    await page.goto(`/producto/${slugUno}`);
    const espec = page.getByRole("region", { name: "Especificaciones" });
    await expect(espec.getByText("Fabricante", { exact: true })).toBeVisible();
    await espec.getByRole("link", { name: FABRICANTE }).click();

    await expect(page).toHaveURL(new RegExp(`/catalogo\\?fabricante=${slugFabricante}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(FABRICANTE);
    await expect(page.locator("main p[role=status]")).toHaveText("2 productos");
    const tarjetas = page.locator('main a[href^="/producto/"]');
    await expect(tarjetas).toHaveCount(2);
    await expect(page.getByRole("link", { name: `Ver producto: ${nombres.uno}` })).toBeVisible();
    await expect(page.getByRole("link", { name: `Ver producto: ${nombres.dos}` })).toBeVisible();
    await expect(page.getByRole("link", { name: `Ver producto: ${nombres.ajena}` })).toHaveCount(0);
  });
});

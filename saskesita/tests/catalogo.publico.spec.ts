import { test, expect } from "./fixtures";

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
      // Cada tarjeta muestra el CTA "Ver producto" (contado) o "Reservar"
      // (preventa). El catálogo nunca lista agotados de contado, así que no
      // aparece el CTA "Agotado" en la grilla.
      await expect(tarjetas.nth(i)).toContainText(/Ver producto|Reservar/);
    }
  });

  test('las tarjetas con poco stock muestran el badge "¡Últimas piezas!"', async ({
    page,
  }) => {
    // Se BUSCA un producto semilla concreto en vez de mirar la página 1 del
    // catálogo: el catálogo ordena por más reciente y pagina, así que los
    // productos que siembran en paralelo los specs del proyecto `dinero`
    // desplazaban a los del seed fuera de la primera página y esta prueba
    // fallaba por contaminación, no por un fallo real. "Peluche Totoro
    // mediano" tiene 2 piezas en el seed → debe llevar el badge de urgencia.
    await page.goto("/catalogo?q=Totoro");

    const conBadge = page.locator('main a[href^="/producto/"]', {
      hasText: "¡Últimas piezas!",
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

  test("ordenar por precio (?orden=precio_asc) mantiene la grilla", async ({
    page,
  }) => {
    await page.goto("/catalogo?orden=precio_asc");
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();
    expect(
      await page.locator('main a[href^="/producto/"]').count(),
    ).toBeGreaterThan(0);
    // El orden seleccionado queda marcado como activo en el panel lateral.
    await expect(
      page.getByRole("link", { name: "Precio: menor a mayor" }),
    ).toBeVisible();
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

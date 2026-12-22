import { test, expect } from "./fixtures";

/**
 * Navegación global: header (logo, buscador, íconos ♡/cuenta/carrito,
 * nav de categorías) y footer (columnas, WhatsApp, copyright).
 *
 * Sólo presencia, href correctos y navegación real. No crea datos.
 */

test.describe("Header", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("el logo enlaza a / y su imagen carga de verdad", async ({ page }) => {
    const logo = page.getByRole("link", { name: /Saskesita.*Inicio/i });
    await expect(logo).toHaveAttribute("href", "/");

    const img = logo.locator("img");
    await expect(img).toBeVisible();
    const ok = await img.evaluate(
      (e) =>
        (e as HTMLImageElement).complete &&
        (e as HTMLImageElement).naturalWidth > 0,
    );
    expect(ok).toBeTruthy();

    // Desde otra página, el logo regresa al inicio.
    await page.goto("/catalogo");
    await page.getByRole("link", { name: /Saskesita.*Inicio/i }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("el buscador está presente", async ({ page }) => {
    await expect(
      page.getByRole("textbox", { name: "Buscar productos" }),
    ).toBeVisible();
  });

  test("los íconos (favoritos, cuenta, carrito) tienen su href", async ({
    page,
  }) => {
    // Acotamos al header (role banner) para no chocar con el ♡ de las tarjetas
    // ni con el CTA "Agregar al carrito" de los productos.
    const header = page.getByRole("banner");

    // Favoritos (♡) → /favoritos (lista de deseos). Se selecciona por su
    // nombre accesible (aria-label="Favoritos" cuando no hay conteo).
    await expect(
      header.getByRole("link", { name: "Favoritos", exact: true }),
    ).toHaveAttribute("href", "/favoritos");

    // Cuenta (👤) → /cuenta. Nombre accesible aria-label="Mi cuenta".
    await expect(
      header.getByRole("link", { name: "Mi cuenta", exact: true }),
    ).toHaveAttribute("href", "/cuenta");

    // Carrito (🛒) → /carrito.
    await expect(
      header.getByRole("link", { name: "Carrito", exact: true }),
    ).toHaveAttribute("href", "/carrito");
  });

  test("la nav de categorías existe con sus enlaces", async ({ page }) => {
    const nav = page.getByRole("navigation", { name: "Categorías" });
    await expect(nav).toBeVisible();

    // "Catálogo" → /catalogo.
    await expect(nav.getByRole("link", { name: "Catálogo" })).toHaveAttribute(
      "href",
      "/catalogo",
    );

    // "Preventas" → /catalogo?preventa=1.
    await expect(nav.getByRole("link", { name: "Preventas" })).toHaveAttribute(
      "href",
      "/catalogo?preventa=1",
    );

    // Cada categoría de la barra apunta a /catalogo?categoria=…
    const categorias = nav.locator('a[href^="/catalogo?categoria="]');
    const total = await categorias.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) {
      const href = await categorias.nth(i).getAttribute("href");
      expect(href).toMatch(/^\/catalogo\?categoria=[a-z0-9-]+$/);
    }
  });

  test("cada enlace del menú de categorías lleva su icono SVG decorativo", async ({
    page,
  }) => {
    const nav = page.getByRole("navigation", { name: "Categorías" });
    const enlaces = nav.getByRole("link");
    const total = await enlaces.count();
    expect(total).toBeGreaterThan(0);

    for (let i = 0; i < total; i++) {
      const enlace = enlaces.nth(i);
      // Un (y solo un) icono SVG por enlace: Catálogo y Preventas llevan el
      // suyo propio y cada categoría el de `IconoCategoria` según su slug.
      const icono = enlace.locator("svg");
      await expect(icono).toHaveCount(1);
      // El icono es decorativo (aria-hidden): el nombre accesible del enlace
      // sigue siendo su texto, no el dibujo.
      await expect(icono).toHaveAttribute("aria-hidden", "true");
      // El enlace conserva texto visible además del icono.
      expect((await enlace.innerText()).trim().length).toBeGreaterThan(0);
    }
  });

  test('clic en "Catálogo" del header navega a /catalogo', async ({ page }) => {
    await page
      .getByRole("navigation", { name: "Categorías" })
      .getByRole("link", { name: "Catálogo" })
      .click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();
  });

  test('clic en "Preventas" del header navega a /catalogo?preventa=1', async ({
    page,
  }) => {
    await page
      .getByRole("navigation", { name: "Categorías" })
      .getByRole("link", { name: "Preventas" })
      .click();
    await expect(page).toHaveURL(/\/catalogo\?preventa=1$/);
  });

  test("clic en una categoría del header filtra el catálogo", async ({
    page,
  }) => {
    const enlace = page
      .getByRole("navigation", { name: "Categorías" })
      .locator('a[href^="/catalogo?categoria="]')
      .first();
    const href = await enlace.getAttribute("href");
    await enlace.click();
    await expect(page).toHaveURL(new RegExp(href!.replace("?", "\\?")));
  });
});

test.describe("Footer", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("muestra sus columnas Tienda, Ayuda y Legal", async ({ page }) => {
    const footer = page.getByRole("contentinfo");
    await expect(footer).toBeVisible();
    await expect(footer.getByRole("heading", { name: "Tienda" })).toBeVisible();
    await expect(footer.getByRole("heading", { name: "Ayuda" })).toBeVisible();
    await expect(footer.getByRole("heading", { name: "Legal" })).toBeVisible();
  });

  test("contiene enlaces, el botón de WhatsApp y el copyright", async ({
    page,
  }) => {
    const footer = page.getByRole("contentinfo");

    // Algunos enlaces representativos de cada columna.
    await expect(footer.getByRole("link", { name: "Figuras" })).toBeVisible();
    await expect(
      footer.getByRole("link", { name: "Cómo comprar" }),
    ).toBeVisible();
    // `exact`: con la tienda encendida el formulario del boletín también enlaza
    // al «Aviso de privacidad» (B7 T2).
    await expect(
      footer.getByRole("link", { name: "Aviso de Privacidad", exact: true }),
    ).toBeVisible();

    // Botón de WhatsApp: solo aparece cuando hay un número real configurado.
    // Con el seed por defecto (número marcador) NO se renderiza, para no dejar
    // un enlace muerto. Si está presente, debe apuntar a wa.me.
    const whatsapp = footer.getByRole("link", { name: /WhatsApp/ });
    if (await whatsapp.count()) {
      await expect(whatsapp.first()).toHaveAttribute("href", /wa\.me\//);
    }

    // Cada enlace del footer tiene atributo href.
    const enlaces = footer.getByRole("link");
    const total = await enlaces.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) {
      await expect(enlaces.nth(i)).toHaveAttribute("href", /.+/);
    }

    // Copyright.
    await expect(footer.getByText(/© 2026 Saskesita/)).toBeVisible();
  });
});

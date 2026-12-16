import { test, expect } from "./fixtures";

/**
 * Página de inicio (`/`): hero, CTA "Ver catálogo", las dos puertas, secciones
 * de productos («Lo más nuevo», colecciones o categorías y preventas),
 * tarjetas y franja de confianza (Sección 6 §2.7).
 *
 * Solo navegación / presencia / imágenes reales. No crea datos.
 */
test.describe("Inicio público (/)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("carga y muestra el hero con su título principal", async ({ page }) => {
    // El <h1> del hero mezcla texto y un <em>, así que comprobamos por trozos.
    const hero = page.getByRole("heading", { level: 1 });
    await expect(hero).toBeVisible();
    await expect(hero).toContainText("atesoran");
    await expect(hero).toContainText("cariño");
  });

  test("el logo del header carga de verdad (imagen real)", async ({ page }) => {
    const logo = page.getByRole("img", { name: /Saskesita/i }).first();
    await expect(logo).toBeVisible();
    const ok = await logo.evaluate(
      (e) =>
        (e as HTMLImageElement).complete &&
        (e as HTMLImageElement).naturalWidth > 0,
    );
    expect(ok).toBeTruthy();
  });

  test('el CTA "Ver catálogo" enlaza a /catalogo y navega', async ({
    page,
  }) => {
    const cta = page.getByRole("link", { name: "Ver catálogo" });
    await expect(cta).toBeVisible();
    await expect(cta).toHaveAttribute("href", "/catalogo");

    await cta.click();
    await expect(page).toHaveURL(/\/catalogo$/);
    await expect(page.getByRole("heading", { name: "Catálogo" })).toBeVisible();
  });

  test("muestra «Lo más nuevo», una sección para explorar y las preventas", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Lo más nuevo" })).toBeVisible();
    // «Colecciones por serie» con 2 series con piezas o más; si no, «Por categoría».
    await expect(
      page.getByRole("heading", { name: /^(Colecciones por serie|Por categoría)$/ }),
    ).toBeVisible();
    // «Preventas por cerrar» (M3) o, si ninguna cierra en 7 días, «En preventa». El seed trae preventas.
    await expect(
      page.getByRole("heading", { name: /^(Preventas por cerrar|En preventa)$/ }),
    ).toBeVisible();
  });

  test("las dos puertas llevan a «En existencia» y a «Preventas»", async ({ page }) => {
    const puertas = page.getByRole("navigation", { name: "Comprar por tipo" });
    await expect(puertas.locator('a[href="/catalogo?disponibles=1"]')).toContainText("En existencia");
    await expect(puertas.locator('a[href="/catalogo?preventa=1"]')).toContainText("Preventas");
  });

  test("las tarjetas de «Lo más nuevo» llevan a una ficha /producto/…", async ({
    page,
  }) => {
    const seccion = page.locator("section", {
      has: page.getByRole("heading", { name: "Lo más nuevo" }),
    });
    const tarjetas = seccion.locator('a[href^="/producto/"]');
    await expect(tarjetas.first()).toBeVisible();
    expect(await tarjetas.count()).toBeGreaterThan(0);

    const href = await tarjetas.first().getAttribute("href");
    expect(href).toMatch(/^\/producto\/.+/);

    await tarjetas.first().click();
    await expect(page).toHaveURL(/\/producto\/.+/);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("las tarjetas de una misma fila de la portada miden lo mismo", async ({ page }) => {
    // Cada tarjeta va en un envoltorio (por el «Cierra el …»); no debe dejarla más baja que su vecina.
    const filas = await page.locator("section div.group").evaluateAll((els) => {
      const porFila = new Map<number, number[]>();
      for (const el of els) {
        const r = el.getBoundingClientRect();
        const top = Math.round(r.top + window.scrollY);
        porFila.set(top, [...(porFila.get(top) ?? []), Math.round(r.height)]);
      }
      return [...porFila.values()];
    });
    expect(filas.some((f) => f.length > 1)).toBe(true);
    for (const alturas of filas) expect(new Set(alturas).size).toBe(1);
  });

  test("los enlaces para explorar apuntan a una serie o a una categoría", async ({ page }) => {
    const seccion = page.locator("section", {
      has: page.getByRole("heading", { name: /^(Colecciones por serie|Por categoría)$/ }),
    });
    const enlaces = seccion.locator('a[href^="/catalogo?"]');
    const total = await enlaces.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) {
      expect(await enlaces.nth(i).getAttribute("href")).toMatch(
        /^\/catalogo\?(categoria|franquicia)=[a-z0-9-]+$/,
      );
    }
    // Navegación real del primer enlace.
    const href = (await enlaces.first().getAttribute("href"))!;
    await enlaces.first().click();
    await expect(page).toHaveURL(new RegExp(href.replace("?", "\\?")));
  });

  test("la franja de confianza está presente", async ({ page }) => {
    await expect(page.getByText("Envío a todo México")).toBeVisible();
    await expect(page.getByText("Pagos seguros")).toBeVisible();
    await expect(page.getByText("Atención cercana")).toBeVisible();
  });
});

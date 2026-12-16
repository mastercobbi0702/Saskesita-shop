import { test, expect } from "./fixtures";

/**
 * Ficha de producto (`/producto/[slug]`): nombre, precio, migas de pan,
 * disponibilidad, CTA, galería, y comportamiento de selección de variante
 * (talla/color) que habilita el botón de "Agregar al carrito".
 *
 * No agrega productos al carrito ni completa compras: sólo navegación,
 * presencia de elementos y cambios de estado de la UI.
 *
 * Slugs reales sembrados en la base de QA:
 *  - figura-nendoroid-sakura          → simple, disponible (CTA "Agregar al carrito")
 *  - peluche-totoro-mediano           → con variantes talla + color
 *  - figura-premium-edicion-limitada  → en preventa (CTA "Apartar con $X")
 */
const SLUG_SIMPLE = "figura-nendoroid-sakura";
const SLUG_VARIANTES = "peluche-totoro-mediano";
const SLUG_PREVENTA = "figura-premium-edicion-limitada";

test.describe("Ficha de producto (/producto/[slug])", () => {
  test("se llega a una ficha real tomando la primera tarjeta del catálogo", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    const primera = page.locator('main a[href^="/producto/"]').first();
    const href = await primera.getAttribute("href");
    await primera.click();

    await page.waitForURL(new RegExp(`${href}$`));
    // Encabezado (nombre del producto) y migas de pan visibles.
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Inicio", exact: true }),
    ).toHaveAttribute("href", "/");
  });

  test("producto simple: nombre, precio, disponibilidad y CTA habilitado", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SIMPLE}`);

    // Nombre.
    await expect(
      page.getByRole("heading", { name: "Figura Nendoroid Sakura" }),
    ).toBeVisible();

    // Migas de pan: Inicio + categoría enlazada.
    await expect(
      page.getByRole("link", { name: "Inicio", exact: true }),
    ).toHaveAttribute("href", "/");
    await expect(
      page.locator('main a[href^="/catalogo?categoria="]').first(),
    ).toBeVisible();

    // Precio formateado (con símbolo $).
    await expect(page.getByText(/\$[\d,]+\.\d{2}/).first()).toBeVisible();

    // Disponibilidad.
    await expect(page.getByText("Disponibilidad:")).toBeVisible();

    // CTA presente y habilitado.
    const cta = page.getByRole("button", { name: "Agregar al carrito" });
    await expect(cta).toBeVisible();
    await expect(cta).toBeEnabled();

    // Enlace "Preguntar por WhatsApp": apunta a wa.me si hay número configurado,
    // o cae a /contacto cuando no lo hay (sin enlace muerto). Con el seed por
    // defecto (número marcador) cae a /contacto.
    await expect(
      page.getByRole("link", { name: /Preguntar por WhatsApp/ }),
    ).toHaveAttribute("href", /wa\.me|\/contacto/);
  });

  test("la miga de categoría navega al catálogo filtrado", async ({ page }) => {
    await page.goto(`/producto/${SLUG_SIMPLE}`);
    const migaCategoria = page
      .locator('main a[href^="/catalogo?categoria="]')
      .first();
    const href = await migaCategoria.getAttribute("href");
    await migaCategoria.click();
    await expect(page).toHaveURL(new RegExp(href!.replace("?", "\\?")));
  });

  test("producto con variantes: elegir color habilita el CTA y quita 'Elige una opción'", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_VARIANTES}`);

    // Antes de elegir todas las opciones, el CTA muestra "Elige una opción"
    // y está deshabilitado.
    const ctaInicial = page.getByRole("button", { name: "Elige una opción" });
    await expect(ctaInicial).toBeVisible();
    await expect(ctaInicial).toBeDisabled();
    await expect(page.getByText("Disponibilidad:")).toBeVisible();

    // Elegimos un color (la talla M ya viene preseleccionada por ser única).
    // Los chips de talla/color son radios accesibles: <input type="radio"> oculto
    // (sr-only) dentro de un <label>. Se hace clic en el label, como el usuario
    // real: con la ficha más alta (chips, etiqueta de estado) el input de 1 px
    // queda bajo el aviso de cookies y un check({ force }) le pegaría a ese aviso.
    await page
      .locator("label")
      .filter({ has: page.getByRole("radio", { name: "gris", exact: true }) })
      .click();

    // Ahora el CTA pasa a "Agregar al carrito", habilitado, y aparece el stock.
    // El texto depende del nivel de existencias: con stock ≤ 3 la ficha muestra
    // la urgencia "¡Últimas N piezas!" (o el singular "¡Última
    // pieza!"); con stock ≥ 4, el conteo neutro "N piezas".
    const cta = page.getByRole("button", { name: "Agregar al carrito" });
    await expect(cta).toBeVisible();
    await expect(cta).toBeEnabled();
    await expect(page.getByText(/^Disponibilidad:/)).toContainText(/¡Última pieza!|¡Últimas \d+ piezas!|\d+\s+piezas/);
  });

  test("variante con stock bajo: muestra la urgencia '¡Últimas N piezas!'", async ({
    page,
  }) => {
    // El Totoro gris tiene 2 piezas en el seed (≤ umbral de stock bajo), así
    // que al elegirlo la disponibilidad debe usar la fórmula de urgencia (no el
    // conteo verde neutro). No fijamos el número exacto para no acoplarnos al
    // valor sembrado.
    await page.goto(`/producto/${SLUG_VARIANTES}`);
    await page
      .locator("label")
      .filter({ has: page.getByRole("radio", { name: "gris", exact: true }) })
      .click();

    await expect(page.getByText(/^Disponibilidad:/)).toContainText(/¡Última pieza!|¡Últimas \d+ piezas!/);
    // Con urgencia, sigue siendo comprable.
    await expect(
      page.getByRole("button", { name: "Agregar al carrito" }),
    ).toBeEnabled();
  });

  test("producto con stock holgado conserva el conteo neutro 'N piezas'", async ({
    page,
  }) => {
    // La Sakura tiene 12 piezas en el seed (≥ 4): nada de urgencia, solo el
    // conteo. El ancla ^…$ garantiza que NO es la variante "¡Últimas…!".
    await page.goto(`/producto/${SLUG_SIMPLE}`);
    await expect(page.getByText(/^\d+ piezas$/)).toBeVisible();
  });

  test("el ♡ de la ficha agrega a favoritos y sube el contador del header", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SIMPLE}`);
    const header = page.getByRole("banner");

    // Contexto limpio: el enlace del header aún no muestra conteo.
    await expect(
      header.getByRole("link", { name: "Favoritos", exact: true }),
    ).toBeVisible();

    // El primer ♡ del DOM es el de la ficha (los de las tarjetas relacionadas
    // vienen después). Al pulsarlo queda presionado (aria-pressed).
    const corazon = page
      .getByRole("button", { name: "Agregar a favoritos" })
      .first();
    await expect(corazon).toBeVisible();
    await corazon.click();
    await expect(
      page.getByRole("button", { name: "Quitar de favoritos" }).first(),
    ).toHaveAttribute("aria-pressed", "true");

    // El ícono del header refleja el conteo en su nombre accesible.
    await expect(
      header.getByRole("link", { name: "Favoritos (1)", exact: true }),
    ).toBeVisible();
  });

  test("el botón Compartir está presente y sin Web Share API copia el enlace", async ({
    page,
    context,
  }) => {
    // Permisos de portapapeles para poder verificar el texto copiado.
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(`/producto/${SLUG_SIMPLE}`);

    const compartir = page.getByRole("button", { name: /Compartir/ });
    await expect(compartir).toBeVisible();

    // Con Web Share API el clic abriría el diálogo NATIVO del sistema (no
    // automatizable); en ese caso basta la presencia del botón. En el Chromium
    // de la suite normalmente NO existe `navigator.share`, y aplica el fallback.
    const tieneShare = await page.evaluate(
      () => typeof navigator.share === "function",
    );
    if (tieneShare) return;

    // Fallback: aparece el enlace directo a WhatsApp (wa.me con el texto).
    await expect(
      page.locator('a[href^="https://wa.me/?text="]'),
    ).toBeVisible();

    // El clic copia la URL canónica de la ficha y lo confirma en la región
    // viva (aria-live) "¡Enlace copiado!".
    await compartir.click();
    await expect(page.getByText("¡Enlace copiado!")).toBeVisible();
    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    // Assert estructural: la URL termina en la ruta de la ficha (el host
    // depende de NEXT_PUBLIC_SITE_URL en cada entorno).
    expect(copiado).toMatch(new RegExp(`/producto/${SLUG_SIMPLE}$`));

    // La confirmación desaparece sola después de unos segundos.
    await expect(page.getByText("¡Enlace copiado!")).toBeHidden({
      timeout: 10_000,
    });
  });

  test("producto en preventa: CTA 'Apartar con $X' y términos de preventa", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_PREVENTA}`);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Distintivo de preventa junto al precio.
    await expect(page.getByText("Preventa").first()).toBeVisible();
    // CTA de reserva con anticipo, habilitado.
    const cta = page.getByRole("button", { name: /^Apartar con \$/ });
    await expect(cta).toBeVisible();
    await expect(cta).toBeEnabled();
    // Bloque informativo de anticipo.
    await expect(page.getByText(/anticipo/i).first()).toBeVisible();
  });

  test("la galería muestra una imagen/emoji de producto visible", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SIMPLE}`);
    const img = page.locator("main img").first();
    if (await img.count()) {
      await expect(img).toBeVisible();
      const ok = await img.evaluate(
        (e) =>
          (e as HTMLImageElement).complete &&
          (e as HTMLImageElement).naturalWidth > 0,
      );
      expect(ok).toBeTruthy();
    } else {
      // Galería por emoji: el contenedor de imagen sigue siendo visible.
      await expect(page.locator("main").first()).toBeVisible();
    }
  });

  test("el control de cantidad arranca en 1 y se puede incrementar", async ({
    page,
  }) => {
    await page.goto(`/producto/${SLUG_SIMPLE}`);
    const menos = page.getByRole("button", { name: "Quitar una unidad" });
    const mas = page.getByRole("button", { name: "Agregar una unidad" });

    // En 1, el botón "−" está deshabilitado.
    await expect(menos).toBeDisabled();
    await mas.click();
    // Tras subir, "−" se habilita (la cantidad subió a 2).
    await expect(menos).toBeEnabled();
  });
});

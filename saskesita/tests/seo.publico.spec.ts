import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import type { Page } from "@playwright/test";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

/**
 * SEO técnico de la tienda pública: theme-color, JSON-LD (Organization,
 * WebSite+SearchAction, Product, BreadcrumbList), canonicals, meta robots
 * noindex, robots.txt y sitemap.xml.
 *
 * OJO: los asserts son ESTRUCTURALES (la URL canónica TERMINA en la ruta
 * esperada, el JSON-LD tiene los tipos correctos) en vez de comparar el host
 * completo, porque la base absoluta depende de NEXT_PUBLIC_SITE_URL y cambia
 * entre local y producción. Solo crea datos (con la MARCA) la prueba del JSON-LD de un contado
 * agotado: el seed no trae ninguno.
 */

/** Producto de contado del seed, estable para la ficha. */
const SLUG = "figura-nendoroid-sakura";

/** Objeto laxo para recorrer JSON-LD sin pelear con el tipado estricto. */
type JsonLd = { [clave: string]: unknown };

/** Lee y parsea todos los <script type="application/ld+json"> de la página. */
async function leerJsonLd(page: Page): Promise<JsonLd[]> {
  const textos = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  return textos.map((texto) => JSON.parse(texto) as JsonLd);
}

/** Busca un nodo por @type, de nivel superior o dentro de un @graph. */
function buscarPorTipo(bloques: JsonLd[], tipo: string): JsonLd | undefined {
  for (const bloque of bloques) {
    if (bloque["@type"] === tipo) return bloque;
    const grafo = bloque["@graph"];
    if (Array.isArray(grafo)) {
      const nodo = (grafo as JsonLd[]).find((n) => n["@type"] === tipo);
      if (nodo) return nodo;
    }
  }
  return undefined;
}

test.describe("SEO global (layout)", () => {
  test("la home emite theme-color #fbeaf0", async ({ page }) => {
    await page.goto("/");

    const meta = page.locator('meta[name="theme-color"]');
    await expect(meta).toHaveCount(1);
    await expect(meta).toHaveAttribute("content", "#fbeaf0");
  });

  test("la home emite JSON-LD @graph con Organization y WebSite (SearchAction hacia /catalogo?q=)", async ({
    page,
  }) => {
    await page.goto("/");
    const bloques = await leerJsonLd(page);

    // Debe existir un bloque @graph (identidad + buscador del sitio).
    expect(bloques.some((b) => Array.isArray(b["@graph"]))).toBe(true);

    const organizacion = buscarPorTipo(bloques, "Organization");
    expect(organizacion).toBeDefined();
    expect(organizacion!.name).toBe("Saskesita");
    expect(typeof organizacion!.url).toBe("string");
    expect(typeof organizacion!.logo).toBe("string");

    const sitio = buscarPorTipo(bloques, "WebSite");
    expect(sitio).toBeDefined();
    expect(sitio!.name).toBe("Saskesita");
    // El WebSite referencia a la Organization como publisher (mismo @id).
    expect((sitio!.publisher as JsonLd)["@id"]).toBe(organizacion!["@id"]);

    // SearchAction: plantilla hacia el buscador real del catálogo.
    const accion = sitio!.potentialAction as JsonLd;
    expect(accion["@type"]).toBe("SearchAction");
    const objetivo = accion.target as JsonLd;
    expect(String(objetivo.urlTemplate)).toContain(
      "/catalogo?q={search_term_string}",
    );
    expect(accion["query-input"]).toBe("required name=search_term_string");
  });
});

test.describe("SEO de la ficha de producto", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`/producto/${SLUG}`);
  });

  test("emite JSON-LD Product con offers completas (itemCondition y priceValidUntil)", async ({
    page,
  }) => {
    const bloques = await leerJsonLd(page);

    const producto = buscarPorTipo(bloques, "Product");
    expect(producto).toBeDefined();

    // El nombre estructurado coincide con el h1 visible de la ficha.
    const h1 = await page
      .getByRole("heading", { level: 1 })
      .first()
      .textContent();
    expect(producto!.name).toBe(h1?.trim());

    const oferta = producto!.offers as JsonLd;
    expect(oferta["@type"]).toBe("Offer");
    expect(oferta.priceCurrency).toBe("MXN");
    // Precio con 2 decimales (toFixed(2) del server).
    expect(String(oferta.price)).toMatch(/^\d+\.\d{2}$/);
    // Quick wins: condición del artículo y vigencia del precio.
    expect(oferta.itemCondition).toBe("https://schema.org/NewCondition");
    expect(String(oferta.priceValidUntil)).toMatch(/^\d{4}-12-31$/);
    expect([
      "https://schema.org/InStock",
      "https://schema.org/PreOrder",
    ]).toContain(oferta.availability);
    // La URL de la oferta apunta a la propia ficha.
    expect(String(oferta.url)).toMatch(
      new RegExp(`/producto/${SLUG}$`),
    );
  });

  test("emite JSON-LD BreadcrumbList coherente con las migas visibles", async ({
    page,
  }) => {
    const bloques = await leerJsonLd(page);

    const migas = buscarPorTipo(bloques, "BreadcrumbList");
    expect(migas).toBeDefined();

    const elementos = migas!.itemListElement as JsonLd[];
    expect(elementos).toHaveLength(4);
    expect(elementos.map((e) => e.position)).toEqual([1, 2, 3, 4]);

    // Inicio → Catálogo → categoría → producto.
    expect(elementos[0].name).toBe("Inicio");
    expect(elementos[1].name).toBe("Catálogo");
    expect(String(elementos[1].item)).toMatch(/\/catalogo$/);
    expect(String(elementos[3].item)).toMatch(
      new RegExp(`/producto/${SLUG}$`),
    );

    // El último eslabón es el producto (mismo nombre que el h1 de la ficha).
    const h1 = await page
      .getByRole("heading", { level: 1 })
      .first()
      .textContent();
    expect(elementos[3].name).toBe(h1?.trim());
  });

  test("tiene canonical absoluto que termina en su propio slug", async ({
    page,
  }) => {
    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveCount(1);
    // Absoluto (http…) y terminando en la ruta limpia de la ficha.
    await expect(canonical).toHaveAttribute(
      "href",
      new RegExp(`^https?://.+/producto/${SLUG}$`),
    );
  });
});

/**
 * B7 T7 (inv: Catálogo 11; C-026) · Un contado agotado no se anuncia como InStock: Google lo
 * mostraría con existencia. Cuenta lo disponible (físico menos apartado), igual que la ficha.
 */
test.describe("JSON-LD de un producto de contado agotado (C-026)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** `offers.availability` del JSON-LD Product de la ficha. */
  async function disponibilidad(page: Page, productoId: string): Promise<unknown> {
    const [{ slug }] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [productoId]);
    await page.goto(`/producto/${slug}`);
    const oferta = buscarPorTipo(await leerJsonLd(page), "Product")?.offers as JsonLd | undefined;
    return oferta?.availability;
  }

  test("sin piezas, o con todas apartadas, declara OutOfStock; con una pieza libre, InStock", async ({ page }) => {
    const sinPiezas = await crearVariante({ nombre: `${MARCA} JsonLd Sin Piezas`, precio: 410, stock: 0 });
    const apartadas = await crearVariante({ nombre: `${MARCA} JsonLd Apartadas`, precio: 410, stock: 2 });
    const { error } = await admin().from("inventario").update({ stock_reservado: 2 }).eq("variante_id", apartadas.varianteId);
    expect(error, error?.message).toBeNull();
    const conPieza = await crearVariante({ nombre: `${MARCA} JsonLd Con Pieza`, precio: 410, stock: 1 });

    expect(await disponibilidad(page, sinPiezas.productoId)).toBe("https://schema.org/OutOfStock");
    expect(await disponibilidad(page, apartadas.productoId)).toBe("https://schema.org/OutOfStock");
    expect(await disponibilidad(page, conPieza.productoId)).toBe("https://schema.org/InStock");
  });
});

test.describe("Open Graph al compartir (regresión auditoría 2026-10)", () => {
  // En Next, `openGraph` de una página REEMPLAZA (no fusiona) el del layout:
  // /catalogo y las fichas sin foto se compartían sin imagen ni site_name.
  // La ficha del seed NO tiene foto, así que ejercita el respaldo de marca.
  for (const ruta of ["/", "/catalogo", `/producto/${SLUG}`]) {
    test(`${ruta} emite og:image absoluta, og:site_name y og:locale`, async ({
      page,
    }) => {
      await page.goto(ruta);

      const imagen = page.locator('meta[property="og:image"]').first();
      await expect(imagen).toHaveAttribute("content", /^https?:\/\/.+/);
      await expect(page.locator('meta[property="og:site_name"]')).toHaveAttribute(
        "content",
        "Saskesita",
      );
      await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
        "content",
        "es_MX",
      );
      // twitter:card es summary_large_image: sin imagen la tarjeta sale rota.
      await expect(
        page.locator('meta[name="twitter:image"]').first(),
      ).toHaveAttribute("content", /^https?:\/\/.+/);
    });
  }
});

test.describe("Canonical del catálogo", () => {
  test("/catalogo canonicaliza a /catalogo sin querystring", async ({
    page,
  }) => {
    await page.goto("/catalogo");

    const canonical = page.locator('link[rel="canonical"]');
    await expect(canonical).toHaveAttribute("href", /\/catalogo$/);
  });

  test("un aterrizaje de categoría tiene canonical propio; con otro orden lleva noindex y sin canonical", async ({
    page,
  }) => {
    // Toma una categoría REAL de la navegación para no inventar slugs.
    await page.goto("/");
    const enlace = page
      .getByRole("navigation", { name: "Categorías" })
      .locator('a[href^="/catalogo?categoria="]')
      .first();
    const href = (await enlace.getAttribute("href"))!;
    expect(href).toMatch(/^\/catalogo\?categoria=.+/);

    await page.goto(href);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      "href",
      new RegExp(`${href.replace("?", "\\?")}$`),
    );
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);

    await page.goto(`${href}&orden=precio_asc`);
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("una búsqueda lleva noindex, follow y no lleva canonical", async ({ page }) => {
    await page.goto("/catalogo?q=sakura");
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex, follow");
    await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  });
});

test.describe("noindex, robots.txt y sitemap.xml", () => {
  test("/carrito, /favoritos y /checkout emiten meta robots noindex,nofollow", async ({
    page,
  }) => {
    for (const ruta of ["/carrito", "/favoritos", "/checkout"]) {
      await page.goto(ruta);

      const robots = page.locator('meta[name="robots"]');
      await expect(robots, `meta robots en ${ruta}`).toHaveAttribute(
        "content",
        /noindex/,
      );
      await expect(robots, `meta robots en ${ruta}`).toHaveAttribute(
        "content",
        /nofollow/,
      );
    }
  });

  test("/robots.txt bloquea las zonas privadas y las rutas transaccionales", async ({
    request,
  }) => {
    const respuesta = await request.get("/robots.txt");
    expect(respuesta.status()).toBe(200);

    const texto = await respuesta.text();
    expect(texto).toContain("Allow: /");
    // Zonas privadas históricas + rutas transaccionales de los quick wins.
    for (const ruta of [
      "/panel/",
      "/cuenta/",
      "/api/",
      "/checkout",
      "/carrito",
      "/confirmacion",
      "/favoritos",
    ]) {
      expect(texto, `Disallow de ${ruta}`).toContain(`Disallow: ${ruta}`);
    }
    // Referencia al sitemap.
    expect(texto).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/);
  });

  test("/sitemap.xml responde sin URLs con querystring e incluye catálogo y fichas", async ({
    request,
  }) => {
    const respuesta = await request.get("/sitemap.xml");
    expect(respuesta.status()).toBe(200);

    const xml = await respuesta.text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);

    // Ninguna URL lleva querystring (las vistas filtradas canonicalizan).
    for (const url of urls) {
      expect(url, `URL con querystring en el sitemap: ${url}`).not.toContain(
        "?",
      );
    }

    // Sí están el catálogo y al menos una ficha de producto.
    expect(urls.some((u) => u.endsWith("/catalogo"))).toBe(true);
    expect(urls.some((u) => u.includes("/producto/"))).toBe(true);
  });
});

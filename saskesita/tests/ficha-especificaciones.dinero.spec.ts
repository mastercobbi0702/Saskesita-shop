import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

/**
 * Ficha · «Especificaciones» (Sección 6 §2.8, fase 7a), sobre un producto
 * sembrado con fabricante, serie y especificaciones de M1. Se entra con
 * page.goto (no con clic) para no depender de una ficha precargada.
 */
const FABRICANTE = `${MARCA} Good Smile Company`;
const SERIE = `${MARCA} Kimetsu no Yaiba`;

test.describe("Ficha · Especificaciones (M1)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let slug = "";

  test.beforeAll(async () => {
    const a = admin();
    const fab = await a
      .from("fabricantes")
      .insert({ nombre: FABRICANTE, slug: `${MARCA}-gsc` })
      .select("id")
      .single();
    if (fab.error || !fab.data) throw new Error(`fabricante: ${fab.error?.message}`);
    const serie = await a
      .from("franquicias")
      .insert({ nombre: SERIE, slug: `${MARCA}-kny` })
      .select("id")
      .single();
    if (serie.error || !serie.data) throw new Error(`serie: ${serie.error?.message}`);
    const { productoId } = await crearVariante({ precio: 900, stock: 3 });
    const { data, error } = await a
      .from("productos")
      .update({
        fabricante_id: fab.data.id,
        franquicia_id: serie.data.id,
        marca: FABRICANTE,
        escala: "1/7",
        altura_cm: 25.5,
        material: "PVC",
        pais_origen: "Japón",
        atributos: [
          { etiqueta: "Escala", valor: "1/7" },
          { etiqueta: "Incluye", valor: "Base transparente" },
        ],
      })
      .eq("id", productoId)
      .select("slug")
      .single();
    if (error || !data) throw new Error(`producto: ${error?.message}`);
    slug = (data as { slug: string }).slug;
  });

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("muestra las especificaciones tipadas y no repite la escala de los atributos", async ({
    page,
  }) => {
    await page.goto(`/producto/${slug}`);
    const filas = page
      .getByRole("region", { name: "Especificaciones" })
      .locator("dl > div");
    await expect(filas.locator("dt")).toHaveText([
      "Fabricante",
      "Serie",
      "Escala",
      "Altura",
      "Material",
      "País de origen",
      "Incluye",
    ]);
    await expect(filas.locator("dd")).toHaveText([
      FABRICANTE,
      SERIE,
      "1/7",
      "25.5 cm",
      "PVC",
      "Japón",
      "Base transparente",
    ]);
    // La línea «Marca:» y el bloque «Ficha técnica» se reemplazaron.
    await expect(page.getByText(/^Marca:/)).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Ficha técnica" })).toHaveCount(0);
  });

  test("el JSON-LD toma brand del fabricante", async ({ page }) => {
    await page.goto(`/producto/${slug}`);
    const bloques = await page
      .locator('script[type="application/ld+json"]')
      .allTextContents();
    const producto = bloques
      .map((t) => JSON.parse(t) as Record<string, unknown>)
      .find((j) => j["@type"] === "Product");
    expect(producto?.brand).toEqual({ "@type": "Brand", name: FABRICANTE });
  });
});

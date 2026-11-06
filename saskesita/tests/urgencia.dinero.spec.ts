/**
 * E2E de los AVISOS DE URGENCIA por stock bajo (siembra productos reales)
 * contra la Supabase LOCAL.
 *
 * Siembra productos de contado con stock 2, 1 y 10 (marcados con la MARCA) y
 * verifica los quick wins de urgencia honesta:
 *  - Catálogo: badge "¡Últimas piezas!" en la tarjeta cuando 0 < stock ≤ 3
 *    (y NO en la de stock holgado).
 *  - Ficha: "¡Solo quedan N piezas!" con stock ≤ 3, en singular con stock 1,
 *    y el conteo verde "N piezas" cuando el stock es holgado (≥ 4).
 *
 * Va en el proyecto `dinero` porque SIEMBRA datos en la BD local (no crea
 * pedidos). Cada producto se busca por su NOMBRE exacto, lo que además
 * garantiza una entrada de caché fresca del catálogo (la clave incluye los
 * filtros). Limpia por MARCA.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

/** Datos que las pruebas necesitan de cada producto sembrado. */
interface Sembrado {
  slug: string;
  nombre: string;
}

let conStock2: Sembrado;
let conStock1: Sembrado;
let conStock10: Sembrado;

/** Lee slug y nombre reales del producto sembrado (sin adivinar contadores). */
async function datosDeProducto(productoId: string): Promise<Sembrado> {
  const { data } = await admin()
    .from("productos")
    .select("slug, nombre")
    .eq("id", productoId)
    .single();
  return data as Sembrado;
}

test.describe("E2E · urgencia de stock en catálogo y ficha (siembra datos)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    const v2 = await crearVariante({ precio: 350, stock: 2 });
    const v1 = await crearVariante({ precio: 350, stock: 1 });
    const v10 = await crearVariante({ precio: 350, stock: 10 });
    [conStock2, conStock1, conStock10] = await Promise.all([
      datosDeProducto(v2.productoId),
      datosDeProducto(v1.productoId),
      datosDeProducto(v10.productoId),
    ]);
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test('catálogo: la tarjeta con stock ≤ 3 muestra "¡Últimas piezas!" y la holgada no', async ({
    page,
  }) => {
    // Se busca cada producto por su NOMBRE exacto, no por la MARCA: la marca
    // es por WORKER y la comparten todos los specs que corren en él, así que
    // `?q=MARCA` puede devolver decenas de productos y paginar, dejando estas
    // tarjetas fuera de la primera página (eso volvía la prueba flaky).
    await page.goto(`/catalogo?q=${encodeURIComponent(conStock2.nombre)}`);

    // Tarjeta con stock 2: badge de urgencia + CTA honesto "Ver producto".
    const tarjetaBaja = page.getByRole("link", {
      name: `Ver producto: ${conStock2.nombre}`,
    });
    await expect(tarjetaBaja).toBeVisible();
    await expect(tarjetaBaja.getByText("¡Últimas piezas!")).toBeVisible();
    await expect(
      tarjetaBaja.getByText("Ver producto", { exact: true }),
    ).toBeVisible();

    // Tarjeta con stock 10: sin badge de urgencia.
    await page.goto(`/catalogo?q=${encodeURIComponent(conStock10.nombre)}`);
    const tarjetaHolgada = page.getByRole("link", {
      name: `Ver producto: ${conStock10.nombre}`,
    });
    await expect(tarjetaHolgada).toBeVisible();
    await expect(tarjetaHolgada.getByText("¡Últimas piezas!")).toHaveCount(0);
  });

  test('ficha: con stock 2 la disponibilidad avisa "¡Solo quedan 2 piezas!"', async ({
    page,
  }) => {
    await page.goto(`/producto/${conStock2.slug}`);

    await expect(
      page.getByRole("heading", { name: conStock2.nombre }),
    ).toBeVisible();
    await expect(page.getByText("¡Solo quedan 2 piezas!")).toBeVisible();
    // El aviso sustituye al conteo verde de stock holgado.
    await expect(page.getByText("2 piezas", { exact: true })).toHaveCount(0);
  });

  test("ficha: con stock 1 el aviso va en singular y con stock holgado se muestra el conteo", async ({
    page,
  }) => {
    // Stock 1 → singular.
    await page.goto(`/producto/${conStock1.slug}`);
    await expect(page.getByText("¡Solo queda 1 pieza!")).toBeVisible();

    // Stock 10 (≥ 4) → conteo neutro "10 piezas", sin aviso de urgencia.
    await page.goto(`/producto/${conStock10.slug}`);
    await expect(page.getByText("10 piezas", { exact: true })).toBeVisible();
    await expect(page.getByText(/¡Solo qued/)).toHaveCount(0);
  });
});

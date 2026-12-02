/**
 * Sección 3 §6 · fotos reales en lugar de emojis: la tarjeta y la ficha sin
 * foto dicen «Foto en camino»; con foto, el carrito y el checkout la muestran.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

async function producto(id: string): Promise<{ slug: string; nombre: string }> {
  const { data } = await admin().from("productos").select("slug, nombre").eq("id", id).single();
  return data as { slug: string; nombre: string };
}

test.describe("E2E · fotos reales (Sección 3 §6)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("sin foto: la tarjeta y la ficha dicen «Foto en camino», sin emojis", async ({ page }) => {
    const v = await crearVariante({ precio: 280, stock: 5 });
    const { nombre } = await producto(v.productoId);
    await page.goto(`/catalogo?q=${encodeURIComponent(nombre)}`);
    const tarjeta = page.getByRole("link", { name: `Ver producto: ${nombre}` });
    await expect(tarjeta).toContainText("Foto en camino");
    await expect(tarjeta).not.toContainText(/🎎|🧸|🎁|📚|🎀/u);
    await tarjeta.click();
    await expect(page.locator("main")).toContainText("Foto en camino");
  });

  test("con foto: el carrito y el checkout muestran la foto del producto", async ({ page }) => {
    const v = await crearVariante({ precio: 280, stock: 5 });
    await admin()
      .from("productos")
      .update({ imagenes: ["/stickers/saskesita-01.png", "/stickers/saskesita-02.png"] })
      .eq("id", v.productoId);
    const { slug, nombre } = await producto(v.productoId);
    await page.goto(`/producto/${slug}`);
    await page.getByRole("button", { name: "Agregar al carrito" }).click();
    await page.goto("/carrito");
    await expect(page.getByRole("link", { name: `Ver ${nombre}` }).locator("img")).toHaveAttribute(
      "src",
      /saskesita-01\.png/,
    );
    await page.goto("/checkout");
    await expect(page.locator('img[src*="saskesita-01.png"]').first()).toBeVisible();
  });
});

/**
 * Sección 3 §3 y §8 · la ficha con vida: etiqueta con punto, chips de serie,
 * categoría y origen, bloque de entrega, CTA que late, «✓ ¡Agregado!» con la
 * mascota y la bolsa que brinca, el corazón que estalla y, en preventa, la
 * etiqueta que palpita con mes y año y «Apartar con $X».
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg } from "./helpers/pedido-confiable";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

async function slugDe(id: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", id).single();
  return (data as { slug: string }).slug;
}

test.describe("E2E · ficha con vida", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("en existencia: etiqueta fija, chips, entrega, CTA que late y bolsa que brinca", async ({ page }) => {
    const v = await crearVariante({ precio: 640, stock: 6 });
    const [serie] = await consultaPg<{ id: string }>(
      "insert into public.franquicias (nombre, slug) values ($1, $2) returning id",
      [`${MARCA} Serie ficha`, `${MARCA}-serie-ficha`],
    );
    await consultaPg("update public.productos set franquicia_id = $2, pais_origen = 'China' where id = $1", [
      v.productoId,
      serie.id,
    ]);
    // El rango sale de la configuración: se lee la de la base local (el servidor la cachea igual).
    const [conf] = await consultaPg<{ valor: { paqueteria?: Record<string, { min: number; max: number }> } | null }>(
      "select valor from public.configuracion where clave = 'tiempos_entrega'",
    );
    const rangos = Object.values(conf?.valor?.paqueteria ?? {});

    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    const etiqueta = page.getByText("En existencia · listo para enviar");
    await expect(etiqueta).toBeVisible();
    await expect(etiqueta.locator(".sk-punto--verde")).toHaveCount(1);
    const chips = page.getByRole("list", { name: "Serie, categoría y origen" });
    await expect(chips).toContainText(`${MARCA} Serie ficha`);
    await expect(chips.getByText("Fabricado en China")).toBeVisible();
    const entrega = page.getByRole("list", { name: "Entrega" });
    await expect(entrega).toContainText("Acapulco: entrega personal");
    if (rangos.length)
      await expect(entrega).toContainText(
        `Paquetería: llega en ${Math.min(...rangos.map((r) => r.min))}–${Math.max(...rangos.map((r) => r.max))} días hábiles`,
      );
    else await expect(entrega).not.toContainText("Paquetería");

    const cta = page.getByRole("button", { name: "Agregar al carrito" });
    await expect(cta).toHaveClass(/sk-late/);
    await cta.click();
    await expect(page.getByRole("button", { name: "✓ ¡Agregado!" })).toBeVisible();
    const aviso = page.getByRole("status").filter({ hasText: "¡Excelente elección!" });
    await expect(aviso).toContainText("¡Agregado al carrito!");
    await expect(aviso.locator('img[src="/adornos/mascota/saskesita-04.v1.avif"]')).toHaveAttribute("aria-hidden", "true");
    await expect(page.getByRole("banner").locator(".sk-brinca")).toHaveText("1");
  });

  test("corazón: al marcar estallan 6 mini corazones; al quitar, no", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 3 });
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await page.getByRole("button", { name: "Agregar a favoritos" }).first().click();
    const marcado = page.getByRole("button", { name: "Quitar de favoritos" }).first();
    await expect(marcado).toHaveAttribute("aria-pressed", "true");
    await expect(marcado.locator(".sk-corazones--estalla .sk-corazon")).toHaveCount(6);
    await marcado.click();
    await expect(page.getByRole("button", { name: "Agregar a favoritos" }).first().locator(".sk-corazon")).toHaveCount(0);
  });

  test("preventa: etiqueta que palpita con mes y año y «Apartar con $X» que late", async ({ page }) => {
    const v = await crearVariante({ precio: 1000, esPreventa: true, anticipoPct: 30, fechaEstimada: "2027-03-15" });
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    const etiqueta = page.getByText("Preventa · llega marzo de 2027").first();
    await expect(etiqueta.locator(".sk-punto--vivo")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Apartar con $300.00" })).toHaveClass(/sk-late/);
    await expect(page.getByText("30% = $300.00", { exact: true })).toBeVisible();
    // La línea del anticipo y el botón dicen lo mismo con la cantidad elegida.
    await page.getByRole("button", { name: "Agregar una unidad" }).click();
    await expect(page.getByRole("button", { name: "Apartar con $600.00" })).toBeVisible();
    await expect(page.getByText("30% = $600.00", { exact: true })).toBeVisible();
  });
});

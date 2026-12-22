/**
 * B2 T13 (inv CAT-06/8) · Se vende la última pieza y la ficha deja de ofrecerla
 * al momento, no en hasta 60 s (`REVALIDATE_CATALOGO_S`): `crearPedidoAction`
 * invalida `productos` con `updateTag`. Corre con el build de producción
 * (proyecto `dinero`), que es donde vive la caché del catálogo.
 * Crea datos reales en la Supabase local y los limpia por MARCA.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { ipDePrueba } from "./helpers/acceso";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

async function slugDe(productoId: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", productoId).single();
  return (data as { slug: string }).slug;
}

/** «Agregar al carrito» en la ficha ya hidratada (un clic antes de hidratar se pierde). */
async function agregarEnFicha(page: Page) {
  const boton = page.getByRole("button", { name: "Agregar al carrito" });
  await expect
    .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
    .toBe(true);
  await boton.click();
}

test.describe("E2E · la caché del catálogo tras comprar (B2 T13)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("se compra la última pieza y la ficha ya dice «Agotado», sin esperar 60 s", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 1 });
    const ficha = `/producto/${await slugDe(v.productoId)}`;

    // 1) La ficha con su única pieza: esta visita deja la ficha en la caché.
    await page.goto(ficha);
    await expect(page.getByText("¡Última pieza!")).toBeVisible();
    await agregarEnFicha(page);

    // 2) Se compra la pieza por el checkout.
    await page.goto("/checkout");
    await page.getByPlaceholder("Tu nombre completo").fill("QA Caché");
    await page.getByPlaceholder("correo@ejemplo.com").fill(`${MARCA}-cache@saskesita.test`);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: "Confirmar pedido" }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });

    // 3) Una sola visita a la ficha, sin recargas: ya trae el stock de hoy.
    await page.goto(ficha);
    // Con la tienda encendida (B7 T2) la ficha agotada ofrece «Avísame cuando vuelva» en lugar del botón.
    if (TIENDA_ENCENDIDA) {
      await expect(page.getByRole("form", { name: "Avísame cuando vuelva" })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: "Agotado" })).toBeDisabled();
    }
    await expect(page.getByRole("button", { name: "Agregar al carrito" })).toHaveCount(0);
  });
});

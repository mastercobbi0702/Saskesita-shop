/**
 * 3h · Con la tienda encendida, la ficha de una preventa muestra el bloque de
 * docs/legal §3.1–3.3 y el carrito mixto, el aviso de §3.5.
 * Corre solo con PRUEBA_ENCENDIDO=1.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apagarTienda, encenderTienda, PROVEEDOR_PRUEBA } from "./helpers/encendido";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

test.describe("E2E · ficha y carrito con la tienda encendida (3h)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("ficha de preventa: bloque fase 3 con derechos y forma de pago", async ({ page }) => {
    const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30 });
    const { data } = await admin().from("productos").select("slug").eq("id", v.productoId).single();
    await page.goto(`/producto/${data!.slug}`);
    // El pie también pinta «Quién te vende» con el mismo correo (3g): se busca dentro del bloque.
    const bloque = page.locator('section[aria-labelledby="preventa-ficha"]');
    await expect(bloque.getByRole("heading", { name: /Tus derechos en una preventa/ })).toBeVisible();
    await expect(bloque.getByText("Apártala con mínimo el 30 % ($300.00).", { exact: false })).toBeVisible();
    await expect(bloque.getByText(/se apartan por transferencia \(no aplica pago contra entrega\)/)).toBeVisible();
    await expect(bloque.getByText(PROVEEDOR_PRUEBA.correo, { exact: false })).toBeVisible();
    await expect(bloque.getByRole("list", { name: "Cómo funciona tu preventa" }).getByRole("listitem")).toHaveCount(5);
    await expect(page.getByText(/Producto en preventa/)).toHaveCount(0);
    // D/H12: la preventa no se paga contra entrega (la BD lo rechaza): la ficha no lo ofrece.
    await expect(page.getByText(/puedes\s+pagar contra entrega/)).toHaveCount(0);
    await expect(page.getByText(/Pago seguro: transferencia$/)).toBeVisible();
    // AA (contraste y estructura) del bloque nuevo.
    const axe = await new AxeBuilder({ page })
      .include('section[aria-labelledby="preventa-ficha"]')
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(axe.violations.filter((x) => x.impact === "critical" || x.impact === "serious")).toEqual([]);
  });

  test("carrito mixto: aviso de envío completo cuando llegue la preventa", async ({ page }) => {
    const fecha = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    await page.addInitScript(
      (items) => window.localStorage.setItem("saskesita_carrito_v1", JSON.stringify(items)),
      [
        { varianteId: "a", slug: `${MARCA}-m`, nombre: "Existencia", categoria: "X", emoji: "🎎", varianteDesc: null, precio: 100, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 5 },
        { varianteId: "b", slug: `${MARCA}-m`, nombre: "Preventa", categoria: "X", emoji: "🎎", varianteDesc: null, precio: 1000, esPreventa: true, anticipoPct: 30, cantidad: 1, stockMax: 99, fechaEstimada: fecha },
      ],
    );
    await page.goto("/carrito");
    const nota = page.getByRole("note").filter({ hasText: "Tu pedido trae piezas en existencia y en preventa." });
    await expect(nota).toBeVisible();
    const axe = await new AxeBuilder({ page }).include("main").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
    expect(axe.violations.filter((x) => x.impact === "critical" || x.impact === "serious")).toEqual([]);
  });
});

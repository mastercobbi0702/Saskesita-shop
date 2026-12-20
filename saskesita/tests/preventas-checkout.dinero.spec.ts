/**
 * Fase 5 · checkout con cupo (spec preventas §2 y §9 «checkout con mensaje de cupo»):
 * sin lugares, el aviso nombra el producto y deja quitarla del carrito.
 * Corre con la tienda apagada (crear_pedido revisa el cupo igual).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { apartar, crearPreventaProducto } from "./helpers/fila";

const CLAVE_CARRITO = "saskesita_carrito_v1";

test.describe("E2E · checkout con cupo de preventa (fase 5)", () => {
  test.skip(!credencialesPresentes(), "Necesita Supabase local.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("sin lugares: mensaje con el producto y «Quitar esta preventa de mi carrito»", async ({ page }) => {
    const p = await crearPreventaProducto({ cupo: 1 });
    await apartar(p.varianteId, 1);
    const art = {
      varianteId: p.varianteId, slug: `${MARCA}-cupo`, nombre: "Preventa con cupo", categoria: "Figura", emoji: "🎎",
      varianteDesc: null, precio: 1000, esPreventa: true, anticipoPct: 50, cantidad: 1, stockMax: 99,
    };
    await page.addInitScript(
      ([clave, a]) => {
        if (!window.localStorage.getItem("fase5-sembrado")) {
          window.localStorage.setItem(clave as string, JSON.stringify(a));
          window.localStorage.setItem("fase5-sembrado", "1");
        }
      },
      [CLAVE_CARRITO, [art]] as const,
    );
    await page.goto("/checkout");
    await page.getByPlaceholder("Tu nombre completo").fill("QA Cupo");
    await page.getByPlaceholder("correo@ejemplo.com").fill(`${MARCA}-cupo-e2e@saskesita.test`);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    // Next también pinta su propio role="alert" (anunciador de rutas): se acota al del formulario.
    const alerta = page.getByRole("alert").filter({ hasText: "Ya no quedan lugares" });
    await expect(alerta).toContainText("Ya no quedan lugares en esta preventa");
    await alerta.getByRole("button", { name: "Quitar esta preventa de mi carrito" }).click();
    await expect.poll(async () => page.evaluate((c) => JSON.parse(localStorage.getItem(c) ?? "[]").length, CLAVE_CARRITO)).toBe(0);
  });
});

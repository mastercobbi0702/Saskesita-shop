/**
 * 3h · Páginas legales «versión fase 3» con la tienda encendida (A.5, A.7):
 * Devoluciones y Ayuda con los datos de la dueña y sin corchetes; Términos por
 * versión con 404 para ?v= malo o inexistente. Corre solo con PRUEBA_ENCENDIDO=1.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { credencialesPresentes } from "./helpers/entorno";
import { apagarTienda, encenderTienda, PROVEEDOR_PRUEBA } from "./helpers/encendido";

test.describe.configure({ mode: "serial" });

test.describe("E2E · páginas legales fase 3 (3h)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
  });

  test("Devoluciones: política fase 3 con los datos de la dueña", async ({ page }) => {
    await page.goto("/legal/devoluciones");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Cancelaciones, devoluciones y reembolsos" })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Resumen: qué pasa con tu dinero" })).toBeVisible();
    await expect(main.getByText(`Correo: ${PROVEEDOR_PRUEBA.correo}`)).toBeVisible();
    const texto = await main.innerText();
    expect(texto).not.toMatch(/[[\]]|garant[ií]a|dep[oó]sito/i);
  });

  test("Ayuda: preguntas fase 3 y tarifa desde 4 piezas", async ({ page }) => {
    await page.goto("/ayuda");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "¿Cómo pago por transferencia y cuánto tiempo tengo?" })).toBeVisible();
    await expect(main.getByRole("columnheader", { name: "Desde 4 piezas" })).toBeVisible();
    await expect(main.getByRole("heading", { name: "¿Cómo funcionan los puntos?" })).toBeVisible();
    expect(await main.innerText()).not.toMatch(/OXXO|envías tu comprobante por WhatsApp|30%, 50% o 100%/);
  });

  test("Términos: ?v= con formato malo o inexistente → 404", async ({ page }) => {
    expect((await page.goto("/legal/terminos?v=abc"))?.status()).toBe(404);
    expect((await page.goto("/legal/terminos?v=99.99"))?.status()).toBe(404);
  });
});

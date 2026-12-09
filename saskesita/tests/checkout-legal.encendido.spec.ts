/**
 * 3h · Checkout con la tienda encendida (A.3 y A.5; docs/legal §4):
 *  - «Antes de confirmar», la entrega estimada y «Quién te vende» van ANTES del botón;
 *  - las casillas nacen sin marcar, el error va junto a cada una y pasan axe;
 *  - con preventa y saldo aparece la casilla de la pena; con todo aceptado se
 *    crea el pedido y guarda las aceptaciones.
 * Corre solo con PRUEBA_ENCENDIDO=1 (ver playwright.config.ts).
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apagarTienda, encenderTienda, PROVEEDOR_PRUEBA } from "./helpers/encendido";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";

test.describe.configure({ mode: "serial" });

function articulo(varianteId: string, precio: number, extra: Record<string, unknown> = {}) {
  return {
    varianteId, slug: `${MARCA}-legal`, nombre: "Producto legal", categoria: "Figura", emoji: "🎎",
    varianteDesc: null, precio, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50, ...extra,
  };
}

async function alCheckout(page: Page, arts: unknown[], email: string) {
  await page.addInitScript(
    ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify(a)),
    [CLAVE_CARRITO, arts] as const,
  );
  await page.goto("/checkout");
  await page.getByPlaceholder("Tu nombre completo").fill("QA Legal");
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
}

async function vaAntesQue(a: Locator, b: Locator): Promise<boolean> {
  const otro = await b.elementHandle();
  return a.evaluate((x, y) => Boolean(y && x.compareDocumentPosition(y as Node) & Node.DOCUMENT_POSITION_FOLLOWING), otro);
}

async function sinCriticos(page: Page) {
  const axe = await new AxeBuilder({ page }).include("form").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  expect(axe.violations.filter((x) => x.impact === "critical" || x.impact === "serious")).toEqual([]);
}

test.describe("E2E · checkout legal con la tienda encendida (3h)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("antes del botón: «Antes de confirmar», la entrega estimada y quién te vende", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await alCheckout(page, [articulo(v.varianteId, 500)], `${MARCA}-legal1@saskesita.test`);
    const boton = page.getByRole("button", { name: /Confirmar pedido/ });
    const bloque = page.getByRole("heading", { name: "Antes de confirmar" });
    const entrega = page.getByText(/^Entrega estimada: entre el .+ con Estafeta\.$/);
    const vendedor = page.getByText(PROVEEDOR_PRUEBA.nombre_comercial).first();
    await expect(bloque).toBeVisible();
    await expect(entrega).toBeVisible();
    await expect(vendedor).toBeVisible();
    await expect(page.getByText("Por ahora la tienda no emite factura (CFDI).")).toBeVisible();
    expect(await vaAntesQue(bloque, boton)).toBe(true);
    expect(await vaAntesQue(entrega, boton)).toBe(true);
    expect(await vaAntesQue(vendedor, boton)).toBe(true);
    for (const nombre of [/Leí y acepto los Términos/, /Leí el Aviso de privacidad/]) {
      await expect(page.getByRole("checkbox", { name: nombre })).not.toBeChecked();
    }
  });

  test("sin casillas no se crea el pedido; el error va junto a cada casilla y pasa axe", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await alCheckout(page, [articulo(v.varianteId, 500)], `${MARCA}-legal2@saskesita.test`);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await expect(page.getByText("Para continuar, acepta los Términos y la Política de cancelaciones.")).toBeVisible();
    await expect(page.getByText("Para continuar, confirma que leíste el Aviso de privacidad.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Leí y acepto los Términos/ })).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("checkbox", { name: /Leí y acepto los Términos/ })).toBeFocused();
    expect(page.url()).toMatch(/\/checkout$/);

    await sinCriticos(page);

    // AA: al marcar una casilla su error se va en el acto, sin esperar otro envío.
    const terminos = page.getByRole("checkbox", { name: /Leí y acepto los Términos/ });
    await terminos.check();
    await expect(terminos).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Para continuar, acepta los Términos y la Política de cancelaciones.")).toBeHidden();
    await expect(page.getByText("Para continuar, confirma que leíste el Aviso de privacidad.")).toBeVisible();
    const privacidad = page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ });
    await privacidad.check();
    await expect(privacidad).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Para continuar, confirma que leíste el Aviso de privacidad.")).toBeHidden();
  });

  test("preventa con saldo: casilla de la pena, axe con ella visible y, con todo aceptado, se guardan las aceptaciones", async ({ page }) => {
    const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30 });
    const fecha = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    await alCheckout(
      page,
      [articulo(v.varianteId, 1000, { esPreventa: true, anticipoPct: 30, stockMax: 99, fechaEstimada: fecha })],
      `${MARCA}-legal3@saskesita.test`,
    );
    const pena = page.getByRole("checkbox", { name: /Acepto las condiciones de mi preventa/ });
    await expect(pena).toBeVisible();
    await expect(pena).not.toBeChecked();
    // H3 (preflight): el control del anticipo y la casilla de la pena también pasan axe.
    await sinCriticos(page);

    await page.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
    await page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
    const errorPena = page.getByText("Para apartar tu preventa, acepta sus condiciones.");
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(errorPena).toBeVisible();
    // AA: marcarla limpia su error en el acto.
    await pena.check();
    await expect(pena).not.toHaveAttribute("aria-invalid", "true");
    await expect(errorPena).toBeHidden();

    // Fix ronda 1: la casilla vale para las cifras que leyó. Si cambia el anticipo
    // (a mano o con «Pagar completo») se desmarca y se limpia su error; si el saldo
    // llega a 0 y vuelve, reaparece sin marcar.
    const anticipo = page.getByLabel(/Anticipo de hoy/);
    await anticipo.fill("400");
    await expect(pena).not.toBeChecked();
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(errorPena).toBeVisible();
    await anticipo.fill("350");
    await expect(errorPena).toBeHidden();
    await pena.check();
    await page.getByRole("button", { name: "Pagar completo" }).click();
    await expect(pena).toBeHidden();
    await anticipo.fill("300");
    await expect(pena).toBeVisible();
    await expect(pena).not.toBeChecked();

    await pena.check();
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data } = await admin()
      .from("pedidos")
      .select("acepto_terminos_en, acepto_pena_preventa_en")
      .eq("numero", numero)
      .single();
    expect(data?.acepto_terminos_en).not.toBeNull();
    expect(data?.acepto_pena_preventa_en).not.toBeNull();
  });
});

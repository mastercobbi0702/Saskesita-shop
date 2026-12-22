/**
 * 3h · El checkout cobra exactamente lo que muestra (LFPC 7 Bis): tarifa por
 * piezas (decisión 8) y anticipo elegido entre el mínimo y el total (§9.1).
 * Crea pedidos reales en la Supabase local y los limpia por MARCA.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";

function articulo(varianteId: string, precio: number, cantidad: number, extra: Record<string, unknown> = {}) {
  return {
    varianteId, slug: `${MARCA}-e2e`, nombre: "Producto E2E", categoria: "Figura", emoji: "🎎",
    varianteDesc: null, precio, esPreventa: false, anticipoPct: null, cantidad, stockMax: 50, ...extra,
  };
}

async function llenarDatos(page: Page, email: string) {
  await page.getByPlaceholder("Tu nombre completo").fill("QA E2E");
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
}

async function pedidoDeUrl(page: Page) {
  await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
  const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
  const { data } = await admin()
    .from("pedidos")
    .select("id, envio_costo, total, pedido_items(anticipo_monto, saldo_monto), pagos(monto)")
    .eq("numero", numero)
    .single();
  return data!;
}

test.describe("E2E · checkout: tarifa por piezas y anticipo elegido (3h)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("4 piezas: el resumen dice «Envío (4 piezas, Estafeta)» y la BD cobra lo mismo", async ({ page }) => {
    const v = await crearVariante({ precio: 100, stock: 10 });
    const { data: cfg } = await admin().from("configuracion").select("valor").eq("clave", "tarifas_envio_desde_4").single();
    const esperado = Number((cfg?.valor as Record<string, number> | null)?.estafeta ?? 200);

    await page.addInitScript(
      ([clave, art]) => window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 100, 4)] as const,
    );
    await page.goto("/checkout");
    await llenarDatos(page, `${MARCA}-tarifa4@saskesita.test`);
    // `exact`: con la tienda encendida «Antes de confirmar» repite el envío con su monto (B7 T2).
    await expect(page.getByText("Envío (4 piezas, Estafeta)", { exact: true })).toBeVisible();

    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    const p = await pedidoDeUrl(page);
    expect(Number(p.envio_costo)).toBe(esperado);
    expect(Number(p.total)).toBe(400 + esperado);
  });

  test("preventa: muestra «mínimo · hasta» y «Pagar completo» deja saldo 0", async ({ page }) => {
    const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30 });
    await page.addInitScript(
      ([clave, art]) => window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 1000, 1, { esPreventa: true, anticipoPct: 30, stockMax: 99 })] as const,
    );
    await page.goto("/checkout");
    await llenarDatos(page, `${MARCA}-completo@saskesita.test`);
    await expect(page.getByText("mínimo $300.00 · hasta $1,000.00")).toBeVisible();
    await page.getByRole("button", { name: "Pagar completo" }).click();
    await expect(page.getByLabel(/Anticipo de hoy/)).toHaveValue("1000");

    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    const p = await pedidoDeUrl(page);
    const renglon = (p.pedido_items as { anticipo_monto: number; saldo_monto: number }[])[0];
    expect(Number(renglon.anticipo_monto)).toBe(1000);
    expect(Number(renglon.saldo_monto)).toBe(0);
    expect(Number((p.pagos as { monto: number }[])[0].monto)).toBe(1000 + 200);
  });
});

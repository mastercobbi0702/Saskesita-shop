/**
 * E2E de la COMPRA DE PREVENTA con anticipo (crea pedidos reales) contra la
 * Supabase LOCAL.
 *
 * Siembra un producto en preventa con `anticipo_pct`, lo compra por UI y
 * verifica que el checkout cobre HOY solo el anticipo (más el envío) dejando el
 * saldo posterior visible; después comprueba en la BD el reparto exacto
 * (`pedido_items.anticipo_monto` / `saldo_monto`, `pagos.monto`) y el estado
 * del pedido según el método de pago (transferencia → `por_validar`;
 * contra entrega → `preventa_anticipo`).
 *
 * Proyecto Playwright `dinero` (sin sesión). Limpia por MARCA al terminar.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import type { Page } from "@playwright/test";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Construye un artículo de carrito de PREVENTA (forma de `ArticuloCarrito`). */
function articuloPreventa(
  varianteId: string,
  precio: number,
  anticipoPct: number,
) {
  return {
    varianteId,
    slug: `${MARCA}-e2e-preventa`,
    nombre: "Producto E2E Preventa",
    categoria: "Figura",
    emoji: "🎎",
    varianteDesc: null,
    precio,
    esPreventa: true,
    anticipoPct,
    cantidad: 1,
    stockMax: 99, // tope alto: la preventa no depende del stock físico
  };
}

/** Llena los datos de envío válidos (CP de Acapulco) y elige Estafeta. */
async function llenarEnvio(page: Page, email: string): Promise<void> {
  await page.getByPlaceholder("Tu nombre completo").fill("QA Preventa");
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
}

test.describe("E2E · compra de preventa con anticipo (crea pedido real)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig(); // estafeta 200, gratis desde 5000
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("preventa con transferencia: hoy se cobra el anticipo y el saldo queda registrado", async ({
    page,
  }) => {
    // Preventa de $1,000 con anticipo del 50% → hoy $500 + envío; saldo $500.
    const v = await crearVariante({
      precio: 1000,
      esPreventa: true,
      anticipoPct: 50,
      stock: 0,
    });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articuloPreventa(v.varianteId, 1000, 50)] as const,
    );
    await page.goto("/checkout");

    // El resumen marca el renglón como preventa y separa el saldo posterior
    // (calculado del anticipo, sin depender de la tarifa de envío en caché).
    await expect(page.getByText("Preventa").first()).toBeVisible();
    await expect(page.getByText(/Llevas preventa/)).toBeVisible();
    await expect(page.getByText("$500.00")).toBeVisible(); // saldo posterior
    await expect(page.getByText("A pagar hoy")).toBeVisible();

    const email = `${MARCA}-prev1@saskesita.test`;
    await llenarEnvio(page, email);
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/confirmacion\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    // La confirmación explica la preventa y el saldo posterior (acotado a
    // <main>: el ticket imprimible oculto duplica montos).
    const principal = page.getByRole("main");
    await expect(principal.getByText("Producto en preventa")).toBeVisible();
    await expect(principal.getByText("Saldo posterior")).toBeVisible();
    await expect(principal.getByText("$500.00")).toBeVisible();
    // Hoy: 1000×50% + 200 de envío = $700.00 (total y también en las
    // instrucciones de transferencia → `.first()`).
    await expect(principal.getByText("$700.00").first()).toBeVisible();

    // BD: totales, reparto anticipo/saldo y pago pendiente por lo de HOY.
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("id, estado, subtotal, envio_costo, total")
      .eq("numero", numero)
      .single();
    expect(pedido!.estado).toBe("por_validar"); // transferencia manda sobre preventa
    expect(Number(pedido!.subtotal)).toBe(1000);
    expect(Number(pedido!.envio_costo)).toBe(200);
    expect(Number(pedido!.total)).toBe(1200);

    const { data: item } = await admin()
      .from("pedido_items")
      .select("es_preventa, anticipo_monto, saldo_monto, cantidad")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(item!.es_preventa).toBe(true);
    expect(Number(item!.anticipo_monto)).toBe(500);
    expect(Number(item!.saldo_monto)).toBe(500);

    const { data: pago } = await admin()
      .from("pagos")
      .select("monto, estado, tipo")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(pago!.estado).toBe("pendiente");
    expect(pago!.tipo).toBe("transferencia_manual");
    expect(Number(pago!.monto)).toBe(700); // 1200 − 500 de saldo posterior
  });

  test("preventa con pago contra entrega: el pedido queda en preventa_anticipo", async ({
    page,
  }) => {
    // Preventa de $900 con anticipo del 30% → hoy $270 + envío; saldo $630.
    const v = await crearVariante({
      precio: 900,
      esPreventa: true,
      anticipoPct: 30,
      stock: 0,
    });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articuloPreventa(v.varianteId, 900, 30)] as const,
    );
    await page.goto("/checkout");

    await expect(page.getByText("$630.00")).toBeVisible(); // saldo posterior

    const email = `${MARCA}-prev2@saskesita.test`;
    // El CP de Acapulco (39300) ya va lleno: habilita el contra entrega.
    await llenarEnvio(page, email);
    await page
      .getByRole("radio", { name: /Pago contra entrega/ })
      .check({ force: true });
    // Contra entrega exige elegir uno de los 4 puntos del T&C (sección E).
    await page
      .getByLabel("Punto de entrega")
      .selectOption("Zócalo de Acapulco");
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/confirmacion\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    const { data: pedido } = await admin()
      .from("pedidos")
      .select("id, estado, total")
      .eq("numero", numero)
      .single();
    expect(pedido!.estado).toBe("preventa_anticipo");
    expect(Number(pedido!.total)).toBe(1100); // 900 + 200 de envío

    const { data: pago } = await admin()
      .from("pagos")
      .select("monto, tipo, estado")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(pago!.tipo).toBe("contra_entrega");
    expect(pago!.estado).toBe("pendiente");
    expect(Number(pago!.monto)).toBe(470); // 1100 − 630 de saldo posterior
  });
});

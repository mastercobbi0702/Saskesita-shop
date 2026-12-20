/**
 * E2E del FLUJO DE CUPONES en el checkout (crea pedidos reales) contra la
 * Supabase LOCAL.
 *
 * Siembra un producto y un cupón con `service_role` (ambos marcados con la
 * MARCA de la corrida), aplica el cupón por UI en el checkout, verifica que el
 * resumen muestre el descuento, completa la compra por transferencia y
 * comprueba en la BD el snapshot (`pedidos.descuento`, `pedidos.cupon_id`) y el
 * consumo de usos del cupón. Limpia todo por MARCA al terminar (los cupones no
 * los cubre `limpiarTodo`, así que se borran aparte por su código marcado).
 *
 * Proyecto Playwright `dinero` (sin sesión). Se SALTA si no hay credenciales.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import type { Page } from "@playwright/test";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Construye un artículo de carrito de contado (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number, cantidad: number) {
  return {
    varianteId,
    slug: `${MARCA}-e2e`,
    nombre: "Producto E2E Cupón",
    categoria: "Figura",
    emoji: "🎎",
    varianteDesc: null,
    precio,
    esPreventa: false,
    anticipoPct: null,
    cantidad,
    stockMax: 50,
  };
}

/**
 * Siembra un cupón de prueba con la MARCA en el código (en MAYÚSCULAS, que es
 * como lo guarda/muestra la tienda). Devuelve su id para las aserciones.
 */
async function sembrarCupon(opts: {
  codigo: string;
  tipo: "monto" | "porcentaje";
  valor: number;
  minimoCompra?: number;
}): Promise<string> {
  const { data, error } = await admin()
    .from("cupones")
    .insert({
      codigo: opts.codigo,
      tipo: opts.tipo,
      valor: opts.valor,
      activo: true,
      minimo_compra: opts.minimoCompra ?? 0,
    })
    .select("id")
    .single();
  if (error || !data) throw new Error(`sembrarCupon: ${error?.message}`);
  return (data as { id: string }).id;
}

/** Llena los datos de envío válidos y elige Estafeta (patrón de dinero.dinero). */
async function llenarEnvio(page: Page, email: string): Promise<void> {
  await page.getByPlaceholder("Tu nombre completo").fill("QA Cupones");
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
}

/** Aplica un código de cupón en el resumen del checkout. */
async function aplicarCupon(page: Page, codigo: string): Promise<void> {
  await page.getByLabel("¿Tienes un cupón?").fill(codigo);
  await page.getByRole("button", { name: "Aplicar" }).click();
}

test.describe("E2E · cupones en el checkout (crea pedido real)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig(); // tarifas conocidas: estafeta 200, gratis desde 5000
  });
  test.afterAll(async () => {
    // Primero los pedidos/productos por MARCA; después los cupones (así el
    // `on delete set null` de pedidos.cupon_id ya no tiene filas que tocar).
    await limpiarTodo();
    await admin().from("cupones").delete().ilike("codigo", `${MARCA}-%`);
  });

  test("cupón de monto fijo: el resumen muestra el descuento y el pedido lo guarda en la BD", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const codigo = `${MARCA}-MONTO100`.toUpperCase();
    const cuponId = await sembrarCupon({
      codigo,
      tipo: "monto",
      valor: 100,
      minimoCompra: 500, // alcanzable con el subtotal de 850
    });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850, 1)] as const,
    );
    await page.goto("/checkout");

    // Aplica el cupón: la previsualización (RPC real) muestra el descuento.
    await aplicarCupon(page, codigo);
    await expect(page.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();
    await expect(page.getByText(`Descuento (${codigo})`)).toBeVisible();
    await expect(page.getByText("−$100.00")).toBeVisible();

    const email = `${MARCA}-cupon1@saskesita.test`;
    await llenarEnvio(page, email);
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    // BD: snapshot del cupón en el pedido y totales con el descuento aplicado.
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("id, estado, subtotal, envio_costo, descuento, cupon_id, total")
      .eq("numero", numero)
      .single();
    expect(pedido).not.toBeNull();
    expect(pedido!.estado).toBe("pendiente_pago"); // 0036: espera su comprobante
    expect(Number(pedido!.subtotal)).toBe(850);
    expect(Number(pedido!.descuento)).toBe(100);
    expect(pedido!.cupon_id).toBe(cuponId);
    expect(Number(pedido!.envio_costo)).toBe(200);
    expect(Number(pedido!.total)).toBe(950); // 850 − 100 + 200

    // El pago pendiente cobra el total ya descontado.
    const { data: pago } = await admin()
      .from("pagos")
      .select("monto, estado")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(pago!.estado).toBe("pendiente");
    expect(Number(pago!.monto)).toBe(950);

    // Y el cupón consumió exactamente un uso.
    const { data: cupon } = await admin()
      .from("cupones")
      .select("usos_actuales")
      .eq("id", cuponId)
      .single();
    expect(cupon!.usos_actuales).toBe(1);
  });

  test("cupón porcentual: descuenta el % del subtotal y queda en la BD", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const codigo = `${MARCA}-DIEZ`.toUpperCase();
    const cuponId = await sembrarCupon({
      codigo,
      tipo: "porcentaje",
      valor: 10,
    });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850, 1)] as const,
    );
    await page.goto("/checkout");

    await aplicarCupon(page, codigo);
    await expect(page.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();
    await expect(page.getByText("−$85.00")).toBeVisible(); // 10% de 850

    const email = `${MARCA}-cupon2@saskesita.test`;
    await llenarEnvio(page, email);
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    const { data: pedido } = await admin()
      .from("pedidos")
      .select("descuento, cupon_id, total")
      .eq("numero", numero)
      .single();
    expect(Number(pedido!.descuento)).toBe(85);
    expect(pedido!.cupon_id).toBe(cuponId);
    expect(Number(pedido!.total)).toBe(965); // 850 − 85 + 200
  });

  test("cupón con mínimo de compra no alcanzado: muestra el motivo y no aplica descuento", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const codigo = `${MARCA}-MINIMO`.toUpperCase();
    await sembrarCupon({
      codigo,
      tipo: "monto",
      valor: 100,
      minimoCompra: 2000, // inalcanzable con el subtotal de 850
    });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850, 1)] as const,
    );
    await page.goto("/checkout");

    await aplicarCupon(page, codigo);

    // La previsualización rechaza el cupón con su motivo y nada se descuenta.
    await expect(page.getByText(/Compra mínima/)).toBeVisible();
    await expect(page.getByText(`Cupón ${codigo} aplicado`)).toHaveCount(0);
    await expect(page.getByText(`Descuento (${codigo})`)).toHaveCount(0);
  });
});

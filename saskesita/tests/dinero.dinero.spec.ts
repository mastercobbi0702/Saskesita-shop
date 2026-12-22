/**
 * E2E del FLUJO DE DINERO de punta a punta (QA-04) contra la Supabase LOCAL.
 *
 * A diferencia de `checkout.publico.spec.ts` (que se detiene en la validación y
 * NO crea pedidos), esta suite COMPLETA una compra real: siembra una variante
 * con `service_role`, la pone en el carrito (localStorage), llena el formulario
 * con datos válidos, confirma el pedido y verifica en la BASE DE DATOS que el
 * pedido se creó con los totales correctos.
 *
 * Proyecto Playwright `dinero` (sin sesión). Se SALTA si no hay credenciales de
 * la Supabase local. Limpia sus datos por `MARCA` al terminar.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Construye un artículo de carrito (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number, cantidad: number) {
  return {
    varianteId,
    slug: `${MARCA}-e2e`,
    nombre: "Producto E2E",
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

test.describe("E2E · flujo de dinero (crea pedido real)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("compra de contado con transferencia: crea el pedido con totales correctos", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850, 1)] as const,
    );
    await page.goto("/checkout");

    const email = `${MARCA}-e2e@saskesita.test`;
    await page.getByPlaceholder("Tu nombre completo").fill("QA E2E");
    await page.getByPlaceholder("correo@ejemplo.com").fill(email);
    await page
      .getByPlaceholder("Calle, número, colonia")
      .fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });

    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;
    expect(numero).toMatch(/^SK-\d+$/);

    // Verificación en la BD: el pedido existe con los totales esperados.
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("estado, subtotal, envio_costo, total, email, metodo_pago")
      .eq("numero", numero)
      .single();
    expect(pedido).not.toBeNull();
    expect(pedido!.email).toBe(email);
    expect(pedido!.estado).toBe("pendiente_pago"); // 0036: espera su comprobante
    expect(Number(pedido!.subtotal)).toBe(850);
    expect(Number(pedido!.envio_costo)).toBe(200);
    expect(Number(pedido!.total)).toBe(1050);

    // Y se creó su pago pendiente por el importe a pagar hoy.
    const { data: pedidoId } = await admin()
      .from("pedidos")
      .select("id")
      .eq("numero", numero)
      .single();
    const { data: pago } = await admin()
      .from("pagos")
      .select("monto, estado, tipo")
      .eq("pedido_id", pedidoId!.id)
      .single();
    expect(pago!.estado).toBe("pendiente");
    expect(Number(pago!.monto)).toBe(1050);
  });

  test("envío gratis al alcanzar el umbral ($5,000) y se refleja en el total", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 50 });

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850, 6)] as const, // 6×850 = 5100 ≥ 5000
    );
    await page.goto("/checkout");

    const email = `${MARCA}-e2e2@saskesita.test`;
    await page.getByPlaceholder("Tu nombre completo").fill("QA E2E Gratis");
    await page.getByPlaceholder("correo@ejemplo.com").fill(email);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle 2");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    const { data: pedido } = await admin()
      .from("pedidos")
      .select("subtotal, envio_costo, total")
      .eq("numero", numero)
      .single();
    expect(Number(pedido!.subtotal)).toBe(5100);
    expect(Number(pedido!.envio_costo)).toBe(0); // envío gratis
    expect(Number(pedido!.total)).toBe(5100);
  });
});

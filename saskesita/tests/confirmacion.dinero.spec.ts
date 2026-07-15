/**
 * E2E de la PÁGINA DE CONFIRMACIÓN /confirmacion/[numero] (crea pedidos reales)
 * contra la Supabase LOCAL.
 *
 * El correo del pedido actúa de secreto: tras el checkout el servidor deja una
 * cookie (`saskesita_pedido`) que autoriza la lectura; sin cookie solo se puede
 * ver el pedido pasando `?email=` con el correo correcto. Aquí se cubren los
 * tres accesos: con cookie (compra por UI), sin cookie (aviso amable) y con
 * `?email=` (pedido creado por RPC, que NO deja cookie en el navegador).
 *
 * Proyecto Playwright `dinero` (sin sesión). Limpia por MARCA al terminar.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { admin, anonimo } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  limpiarTodo,
  payloadPedido,
} from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Construye un artículo de carrito de contado (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number, cantidad: number) {
  return {
    varianteId,
    slug: `${MARCA}-e2e`,
    nombre: "Producto E2E Confirmación",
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

/** Nombre real del producto sembrado (lo que muestran los renglones del pedido). */
async function nombreDeProducto(productoId: string): Promise<string> {
  const { data } = await admin()
    .from("productos")
    .select("nombre")
    .eq("id", productoId)
    .single();
  return (data as { nombre: string }).nombre;
}

test.describe("E2E · confirmación de pedido (crea pedido real)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("tras la compra, la cookie del checkout permite ver la confirmación completa", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const nombre = await nombreDeProducto(v.productoId);

    await page.addInitScript(
      ([clave, art]) =>
        window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, articulo(v.varianteId, 850, 1)] as const,
    );
    await page.goto("/checkout");

    const email = `${MARCA}-conf1@saskesita.test`;
    await page.getByPlaceholder("Tu nombre completo").fill("QA Confirmación");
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
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/confirmacion\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    // Con la cookie del checkout la página muestra el pedido completo. Se acota
    // a <main> porque el ticket imprimible (oculto) duplica varios textos.
    const principal = page.getByRole("main");
    await expect(
      principal.getByRole("heading", { name: "¡Gracias por tu compra!" }),
    ).toBeVisible();
    await expect(principal.getByText(numero)).toBeVisible();
    await expect(
      principal.getByRole("heading", { name: "Resumen de tu pedido" }),
    ).toBeVisible();
    await expect(principal.getByText(nombre)).toBeVisible();
    await expect(principal.getByText("A pagar hoy")).toBeVisible();
    // 850 + 200 de envío = $1,050.00 (aparece en el total y en las
    // instrucciones de transferencia, por eso `.first()`).
    await expect(principal.getByText("$1,050.00").first()).toBeVisible();
    await expect(
      principal.getByRole("heading", { name: "Completa tu transferencia" }),
    ).toBeVisible();
    // El ticket imprimible está disponible desde la confirmación.
    await expect(
      principal.getByRole("button", { name: /Imprimir \/ Descargar ticket/ }),
    ).toBeVisible();
  });

  test("sin cookie muestra el aviso de acceso y con ?email= sí muestra el pedido", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const nombre = await nombreDeProducto(v.productoId);
    const email = `${MARCA}-conf2@saskesita.test`;

    // El pedido se crea por RPC (misma función que usa el checkout), así el
    // NAVEGADOR nunca recibe la cookie `saskesita_pedido`.
    const { data, error } = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email,
      }),
    });
    expect(error).toBeNull();
    const numero = (data as { numero: string }).numero;
    expect(numero).toMatch(/^SK-\d+$/);

    // Sin cookie y sin ?email=: aviso amable, sin datos del pedido.
    await page.goto(`/confirmacion/${numero}`);
    await expect(
      page.getByRole("heading", { name: `Tu pedido ${numero}` }),
    ).toBeVisible();
    await expect(
      page.getByText(/Para ver los detalles de tu pedido/),
    ).toBeVisible();
    await expect(page.getByText("Resumen de tu pedido")).toHaveCount(0);
    await expect(page.getByText(nombre)).toHaveCount(0);

    // Con ?email= correcto (el secreto del pedido): sí se muestra todo.
    await page.goto(
      `/confirmacion/${numero}?email=${encodeURIComponent(email)}`,
    );
    const principal = page.getByRole("main");
    await expect(
      principal.getByRole("heading", { name: "¡Gracias por tu compra!" }),
    ).toBeVisible();
    await expect(principal.getByText(numero)).toBeVisible();
    await expect(principal.getByText(nombre)).toBeVisible();
    await expect(principal.getByText("A pagar hoy")).toBeVisible();
  });
});

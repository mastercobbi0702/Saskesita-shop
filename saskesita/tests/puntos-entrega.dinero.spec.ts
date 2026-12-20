/**
 * E2E de los PUNTOS DE ENTREGA PERSONAL (T&C sección E) en el checkout, contra
 * la Supabase LOCAL (crea pedidos reales).
 *
 * El pago CONTRA ENTREGA es solo en Acapulco y en 4 puntos oficiales; el
 * checkout exige elegir uno cuando ese método está SELECCIONADO y lo persiste
 * dentro del jsonb `direccion_envio` del pedido (`punto_entrega`), sin
 * migración. Aquí se cubre: el <select> aparece SOLO con contra entrega
 * elegido, es requerido (sin punto no se envía), la compra completa persiste
 * el punto en la BD y la confirmación lo muestra; y con otro método el punto
 * NO viaja aunque se haya elegido antes de cambiar de método.
 *
 * Proyecto Playwright `dinero` (sin sesión). Se SALTA si no hay credenciales
 * de la Supabase local. Limpia sus datos por `MARCA` al terminar.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import type { Page } from "@playwright/test";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { asegurarConfig, crearVariante, limpiarTodo, telefonoPrueba } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/**
 * Los 4 puntos oficiales del T&C (sección E), duplicados A PROPÓSITO respecto
 * a `PUNTOS_ENTREGA_ACAPULCO`: si la constante se desalinea de los términos
 * publicados, esta suite lo detecta.
 */
const PUNTOS_TYC = [
  "Walmart Las Palmas Diamante (Colosio)",
  "Zócalo de Acapulco",
  "Galerías Acapulco",
  "Galerías Diana",
];

/** Construye un artículo de carrito de contado (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number, cantidad: number) {
  return {
    varianteId,
    slug: `${MARCA}-e2e`,
    nombre: "Producto E2E Punto Entrega",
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

/** Siembra el carrito en localStorage y navega a `/checkout`. */
async function irAlCheckout(page: Page, varianteId: string): Promise<void> {
  await page.addInitScript(
    ([clave, art]) =>
      window.localStorage.setItem(clave as string, JSON.stringify([art])),
    [CLAVE_CARRITO, articulo(varianteId, 850, 1)] as const,
  );
  await page.goto("/checkout");
}

/** Llena datos y dirección válidos con CP de Acapulco (39300) + Estafeta. */
async function llenarDatosAcapulco(
  page: Page,
  email: string,
  // B2 T8 (A/H5): con contra entrega el WhatsApp es obligatorio. null = no se llena.
  telefono: string | null = telefonoPrueba(),
): Promise<void> {
  await page.getByPlaceholder("Tu nombre completo").fill("QA Punto Entrega");
  if (telefono !== null) await page.getByLabel("Teléfono (WhatsApp)").fill(telefono);
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page
    .getByPlaceholder("Calle, número, colonia")
    .fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
}

test.describe("E2E · puntos de entrega personal (contra entrega)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("el selector aparece SOLO con contra entrega elegido y lista los 4 puntos del T&C", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    await irAlCheckout(page, v.varianteId);

    const select = page.getByLabel("Punto de entrega");

    // Con el método por defecto (transferencia) NO hay selector, ni siquiera
    // tras escribir un CP de Acapulco: solo aparece al ELEGIR contra entrega.
    await expect(select).toHaveCount(0);
    await page.getByPlaceholder("39300").fill("39300");
    await expect(select).toHaveCount(0);

    await page
      .getByRole("radio", { name: /Pago contra entrega/ })
      .check({ force: true });
    await expect(select).toBeVisible();

    // Las opciones reales (sin el placeholder) son EXACTAMENTE los 4 puntos
    // publicados en los términos, en su orden.
    await expect(select.locator('option:not([value=""])')).toHaveText(
      PUNTOS_TYC,
    );

    // Debajo del punto (docs/legal §4.1; B2 T8, A/H5): la entrega se coordina por WhatsApp.
    await expect(
      page.getByText(
        "Te escribimos por WhatsApp para acordar día y hora dentro de las 72 horas de tu apartado.",
      ),
    ).toBeVisible();

    // Al volver a transferencia, el selector desaparece (no aplica).
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });
    await expect(select).toHaveCount(0);
  });

  test("contra entrega: sin punto no se envía; con punto se crea el pedido, se persiste en BD y la confirmación lo muestra", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    await irAlCheckout(page, v.varianteId);

    const email = `${MARCA}-punto1@saskesita.test`;
    await llenarDatosAcapulco(page, email);
    await page
      .getByRole("radio", { name: /Pago contra entrega/ })
      .check({ force: true });

    // Requerido: sin punto elegido, el envío se bloquea con error y NO se
    // crea ningún pedido.
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(
      page.getByText("Elige un punto de entrega en Acapulco."),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/checkout/);
    const { data: sinPedidos } = await admin()
      .from("pedidos")
      .select("id")
      .eq("email", email);
    expect(sinPedidos ?? []).toHaveLength(0);

    // Con un punto elegido, la compra se completa.
    await page
      .getByLabel("Punto de entrega")
      .selectOption("Zócalo de Acapulco");
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;
    expect(numero).toMatch(/^SK-\d+$/);

    // Verificación en la BD: el punto quedó DENTRO del jsonb de dirección.
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("email, metodo_pago, direccion_envio")
      .eq("numero", numero)
      .single();
    expect(pedido).not.toBeNull();
    expect(pedido!.email).toBe(email);
    expect(pedido!.metodo_pago).toBe("contra_entrega");
    expect(
      (pedido!.direccion_envio as { punto_entrega?: string }).punto_entrega,
    ).toBe("Zócalo de Acapulco");

    // La confirmación muestra el punto de entrega. Se acota a <main> porque el
    // ticket imprimible (oculto) duplica varios textos.
    const principal = page.getByRole("main");
    await expect(principal.getByText(/Punto de entrega/)).toBeVisible();
    await expect(principal.getByText("Zócalo de Acapulco")).toBeVisible();
  });

  test("B2 T8 (A/H5): contra entrega sin WhatsApp no se envía y el foco va al campo; con «+52 …» se guarda en 10 dígitos", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    await irAlCheckout(page, v.varianteId);

    const email = `${MARCA}-punto-tel@saskesita.test`;
    await llenarDatosAcapulco(page, email, null);
    await page
      .getByRole("radio", { name: /Pago contra entrega/ })
      .check({ force: true });
    await page.getByLabel("Punto de entrega").selectOption("Galerías Acapulco");
    const campo = page.getByRole("textbox", { name: "Teléfono (WhatsApp)" });
    await expect(campo).toHaveAttribute("aria-required", "true");

    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(
      page.getByText("Para pago contra entrega necesitamos tu WhatsApp (10 dígitos)."),
    ).toBeVisible();
    await expect(campo).toBeFocused();
    await expect(page).toHaveURL(/\/checkout/);
    const { data: sinPedidos } = await admin()
      .from("pedidos")
      .select("id")
      .eq("email", email);
    expect(sinPedidos ?? []).toHaveLength(0);

    // Con lada de país y espacios: el pedido guarda los 10 dígitos.
    const tel = telefonoPrueba();
    await campo.fill(`+52 ${tel.slice(0, 3)} ${tel.slice(3, 6)} ${tel.slice(6)}`);
    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data: pedido } = await admin()
      .from("pedidos")
      .select("metodo_pago, telefono")
      .eq("numero", numero)
      .single();
    expect(pedido!.metodo_pago).toBe("contra_entrega");
    expect(pedido!.telefono).toBe(tel);
    expect(pedido!.telefono).toMatch(/^\d{10}$/);
  });

  test("con transferencia el punto NO viaja aunque se haya elegido antes de cambiar de método", async ({
    page,
  }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    await irAlCheckout(page, v.varianteId);

    const email = `${MARCA}-punto2@saskesita.test`;
    await llenarDatosAcapulco(page, email);

    // Elige contra entrega + un punto… y luego se arrepiente y cambia a
    // transferencia: el punto elegido debe IGNORARSE en el pedido.
    await page
      .getByRole("radio", { name: /Pago contra entrega/ })
      .check({ force: true });
    await page.getByLabel("Punto de entrega").selectOption("Galerías Diana");
    await page
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });
    await expect(page.getByLabel("Punto de entrega")).toHaveCount(0);

    await marcarCasillasLegales(page);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;

    const { data: pedido } = await admin()
      .from("pedidos")
      .select("metodo_pago, direccion_envio")
      .eq("numero", numero)
      .single();
    expect(pedido!.metodo_pago).toBe("transferencia_manual");
    // El jsonb de dirección NO contiene la clave punto_entrega.
    expect(pedido!.direccion_envio).not.toHaveProperty("punto_entrega");

    // Y la confirmación no menciona ningún punto de entrega.
    await expect(
      page.getByRole("main").getByText(/Punto de entrega/),
    ).toHaveCount(0);
  });
});

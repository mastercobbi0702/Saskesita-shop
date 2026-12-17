/**
 * B2 T7 · A/H1 (T&C 3.2): el carrito se pone al día solo y, si un precio cambia
 * entre la pantalla y «Confirmar pedido», la clienta ve PRECIO_CAMBIO y no se
 * crea el pedido; al confirmar otra vez paga el precio nuevo que ya ve.
 * Crea datos reales en la Supabase local y los limpia por MARCA.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { DB_URL } from "./helpers/limpieza";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const NOMBRE = "Producto precios";

function articulo(varianteId: string, precio: number, extra: Record<string, unknown> = {}) {
  return {
    varianteId, slug: `${MARCA}-precios`, nombre: NOMBRE, categoria: "Figura",
    varianteDesc: null, precio, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50, ...extra,
  };
}

/** Siembra el carrito UNA vez por pestaña: al recargar se lee lo que guardó la tienda web. */
async function sembrarUnaVez(page: Page, arts: unknown[]) {
  await page.addInitScript(
    ([clave, a]) => {
      if (window.sessionStorage.getItem("qa-sembrado")) return;
      window.localStorage.setItem(clave as string, JSON.stringify(a));
      window.sessionStorage.setItem("qa-sembrado", "1");
    },
    [CLAVE_CARRITO, arts] as const,
  );
}

async function sql(texto: string, valores: unknown[]) {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query(texto, valores);
  } finally {
    await c.end();
  }
}

async function llenarDatos(page: Page, email: string) {
  await page.getByPlaceholder("Tu nombre completo").fill("QA Precios");
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
}

async function pedidosDe(email: string): Promise<number> {
  const { count } = await admin().from("pedidos").select("id", { count: "exact", head: true }).eq("email", email);
  return count ?? 0;
}

test.describe("E2E · el carrito se pone al día y PRECIO_CAMBIO en pantalla (B2 T7)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("carrito guardado con $400 para una pieza de $500: avisa, cobra $500 y al recargar ya no avisa", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await sembrarUnaVez(page, [articulo(v.varianteId, 400)]);
    await page.goto("/carrito");

    const aviso = page.getByRole("status").filter({ hasText: `El precio de ${NOMBRE} cambió de $400.00 a $500.00.` });
    await expect(aviso).toBeVisible();
    await expect(page.getByText("Subtotal (1 artículo)").locator("xpath=..")).toContainText("$500.00");
    // Lo guardado ya está al día.
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]")[0]?.precio, CLAVE_CARRITO)).toBe(500);

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Subtotal (1 artículo)").locator("xpath=..")).toContainText("$500.00");
    await expect(page.getByText(/El precio de .+ cambió/)).toHaveCount(0);
  });

  test("producto que pasa a inactivo: aviso y carrito vacío", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    await sql("update public.productos set estado = 'inactivo' where id = $1", [v.productoId]);
    await sembrarUnaVez(page, [articulo(v.varianteId, 300)]);
    await page.goto("/carrito");

    await expect(
      page.getByRole("status").filter({ hasText: `${NOMBRE} ya no está disponible y la quitamos de tu carrito.` }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tu carrito está vacío" })).toBeVisible();
  });

  test("el precio cambia antes de «Confirmar pedido»: PRECIO_CAMBIO sin pedido y, al confirmar otra vez, se cobra el nuevo", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    const email = `${MARCA}-precio-cambio@saskesita.test`;
    await sembrarUnaVez(page, [articulo(v.varianteId, 500)]);
    await page.goto("/checkout");
    await llenarDatos(page, email);
    const boton = page.getByRole("button", { name: "Confirmar pedido" });
    await expect(boton).toBeEnabled();

    await sql("update public.productos set precio_base = 650 where id = $1", [v.productoId]);
    await boton.click();

    await expect(page.getByText(/^El precio de .+ cambió; revisa tu resumen antes de confirmar\.$/)).toBeVisible();
    expect(await pedidosDe(email)).toBe(0);
    // El resumen ya está al día: subtotal $650 y el aviso con las dos cifras.
    await expect(page.getByText("Subtotal", { exact: true }).locator("xpath=..")).toContainText("$650.00");
    await expect(page.getByRole("status").filter({ hasText: `El precio de ${NOMBRE} cambió de $500.00 a $650.00.` })).toBeVisible();

    await boton.click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data } = await admin()
      .from("pedidos")
      .select("total, envio_costo, pedido_items(precio_unitario)")
      .eq("numero", numero)
      .single();
    expect(Number((data!.pedido_items as { precio_unitario: number }[])[0].precio_unitario)).toBe(650);
    expect(Number(data!.total)).toBe(650 + Number(data!.envio_costo));
    expect(Number(data!.envio_costo)).toBe(200);
  });
});

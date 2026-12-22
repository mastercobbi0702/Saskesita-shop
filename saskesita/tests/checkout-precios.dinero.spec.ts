/**
 * B2 T7 · A/H1 (T&C 3.2): el carrito se pone al día solo y, si un precio cambia
 * entre la pantalla y «Confirmar pedido», la clienta ve PRECIO_CAMBIO y no se
 * crea el pedido; al confirmar otra vez paga el precio nuevo que ya ve.
 * Crea datos reales en la Supabase local y los limpia por MARCA.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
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

/**
 * Sin violaciones serious ni critical (WCAG 2.0 A/AA y 2.2 AA) con los avisos en pantalla;
 * `solo` acota el análisis a una parte de la página.
 */
async function sinFallasGraves(page: Page, solo?: string) {
  const axe = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]);
  const r = await (solo ? axe.include(solo) : axe).analyze();
  const graves = r.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
  expect(graves, JSON.stringify(graves.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`))).toEqual([]);
}

/** Cupón de porcentaje con la MARCA en el código (lo borra el afterAll). */
async function sembrarCupon(codigo: string, porcentaje: number): Promise<string> {
  const { data, error } = await admin()
    .from("cupones")
    .insert({ codigo, tipo: "porcentaje", valor: porcentaje, activo: true, minimo_compra: 0 })
    .select("id")
    .single();
  if (error || !data) throw new Error(`sembrarCupon: ${error?.message}`);
  return (data as { id: string }).id;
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
    // Primero los pedidos (cupon_id pasa a null), después los cupones de la MARCA.
    await limpiarTodo();
    await admin().from("cupones").delete().ilike("codigo", `${MARCA}-%`);
  });

  test("carrito guardado con $400 para una pieza de $500: avisa, cobra $500 y al recargar ya no avisa", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await sembrarUnaVez(page, [articulo(v.varianteId, 400)]);
    await page.goto("/carrito");

    const aviso = page.getByRole("status").filter({ hasText: `El precio de ${NOMBRE} cambió de $400.00 a $500.00.` });
    await expect(aviso).toBeVisible();
    // El aviso es una región viva que no rompe la página para lectores de pantalla.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await sinFallasGraves(page);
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
    await marcarCasillasLegales(page);
    await boton.click();

    await expect(page.getByText(/^El precio de .+ cambió; revisa tu resumen antes de confirmar\.$/)).toBeVisible();
    expect(await pedidosDe(email)).toBe(0);
    // El resumen ya está al día: subtotal $650 y el aviso con las dos cifras.
    await expect(page.getByText("Subtotal", { exact: true }).locator("xpath=..")).toContainText("$650.00");
    await expect(page.getByRole("status").filter({ hasText: `El precio de ${NOMBRE} cambió de $500.00 a $650.00.` })).toBeVisible();
    // Solo los avisos: el recuadro de error (rojo sobre #FBEDED, de 2026-06) tiene su propio
    // hallazgo de contraste, fuera de esta tarea.
    await sinFallasGraves(page, '[role="status"]');

    await marcarCasillasLegales(page);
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

  test("con un cupón de 10 %: tras PRECIO_CAMBIO el descuento se recalcula y al confirmar otra vez se cobra el 10 % del precio nuevo", async ({ page }) => {
    const v = await crearVariante({ precio: 850, stock: 5 });
    const codigo = `${MARCA}-PRECIO10`.toUpperCase();
    const cuponId = await sembrarCupon(codigo, 10);
    const email = `${MARCA}-precio-cupon@saskesita.test`;
    await sembrarUnaVez(page, [articulo(v.varianteId, 850)]);
    await page.goto("/checkout");
    await llenarDatos(page, email);
    await page.getByLabel("¿Tienes un cupón?").fill(codigo);
    await page.getByRole("button", { name: "Aplicar" }).click();
    await expect(page.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();
    await expect(page.getByText("−$85.00")).toBeVisible();
    const boton = page.getByRole("button", { name: "Confirmar pedido" });
    await expect(boton).toBeEnabled();

    await sql("update public.productos set precio_base = 1000 where id = $1", [v.productoId]);
    await marcarCasillasLegales(page);
    await boton.click();

    await expect(page.getByText(/^El precio de .+ cambió; revisa tu resumen antes de confirmar\.$/)).toBeVisible();
    expect(await pedidosDe(email)).toBe(0);
    // El cupón se vuelve a calcular con el subtotal nuevo: 10 % de $1,000.00.
    await expect(page.getByText("Subtotal", { exact: true }).locator("xpath=..")).toContainText("$1,000.00");
    await expect(page.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();
    await expect(page.getByText("−$100.00")).toBeVisible();
    await expect(page.getByText("−$85.00")).toHaveCount(0);

    await marcarCasillasLegales(page);
    await boton.click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data } = await admin()
      .from("pedidos")
      .select("subtotal, descuento, cupon_id, envio_costo, total")
      .eq("numero", numero)
      .single();
    expect(Number(data!.subtotal)).toBe(1000);
    expect(Number(data!.descuento)).toBe(100);
    expect(data!.cupon_id).toBe(cuponId);
    expect(Number(data!.envio_costo)).toBe(200);
    expect(Number(data!.total)).toBe(1100); // 1000 − 100 + 200
  });

  test("«Confirmar pedido» espera al refresco («Actualizando precios…») y se habilita si el refresco falla", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await sembrarUnaVez(page, [articulo(v.varianteId, 500)]);
    // Se retiene la petición del refresco (acción de servidor con el id, sin datos de la clienta)
    // y luego se corta: la red es crear_pedido, así que el checkout no se queda bloqueado.
    let soltar!: () => void;
    const retenida = new Promise<void>((r) => {
      soltar = r;
    });
    let interceptada = false;
    await page.route("**/checkout", async (route) => {
      const req = route.request();
      const cuerpo = req.postData() ?? "";
      if (req.method() === "POST" && req.headers()["next-action"] && cuerpo.includes(v.varianteId) && !cuerpo.includes("email")) {
        interceptada = true;
        await retenida;
        await route.abort("failed");
      } else {
        await route.continue();
      }
    });
    await page.goto("/checkout");

    const esperando = page.getByRole("button", { name: "Actualizando precios…" });
    await expect(esperando).toBeVisible();
    await expect(esperando).toBeDisabled();
    expect(interceptada).toBe(true);

    soltar();
    await expect(page.getByRole("button", { name: "Confirmar pedido" })).toBeEnabled();
    await expect(esperando).toHaveCount(0);
  });
});

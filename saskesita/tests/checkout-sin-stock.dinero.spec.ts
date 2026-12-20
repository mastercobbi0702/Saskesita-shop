/**
 * B2 T7 · Ajuste del maestro (hueco Compra 8 y Barrido 15): lo que cambia
 * entre el carrito y «Confirmar pedido» se ve en pantalla con el mensaje de
 * `codigos.ts`, no se crea pedido y el carrito se pone al día.
 *  - la última pieza se vende → SIN_STOCK;
 *  - el producto se desactiva → PRODUCTO_NO_DISPONIBLE;
 *  - un carrito de 21 piezas queda en 20 con aviso (T&C 3.7) y, si se fuerza la
 *    petición con 21, sale LIMITE_PIEZAS_EXCEDIDO.
 * Crea datos reales en la Supabase local y los limpia por MARCA.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { marcarCasillasLegales } from "./helpers/checkout";
import { mensajeDeError } from "../src/lib/errores/codigos";
import { ipDePrueba } from "./helpers/acceso";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { DB_URL } from "./helpers/limpieza";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const NOMBRE = "Producto sin stock";

function articulo(varianteId: string, precio: number, extra: Record<string, unknown> = {}) {
  return {
    varianteId, slug: `${MARCA}-sin-stock`, nombre: NOMBRE, categoria: "Figura",
    varianteDesc: null, precio, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50, ...extra,
  };
}

/** Siembra el carrito UNA vez por pestaña: después manda lo que guardó la tienda web. */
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
  await page.getByPlaceholder("Tu nombre completo").fill("QA Sin Stock");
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

async function slugDe(productoId: string): Promise<string> {
  const { data } = await admin().from("productos").select("slug").eq("id", productoId).single();
  return (data as { slug: string }).slug;
}

/** «Agregar al carrito» en la ficha ya hidratada (un clic antes de hidratar se pierde; ver carrito.publico). */
async function agregarEnFicha(page: Page) {
  const boton = page.getByRole("button", { name: "Agregar al carrito" });
  await expect
    .poll(() => boton.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps$"))), { timeout: 20_000 })
    .toBe(true);
  await boton.click();
}

const carritoGuardado = (page: Page) =>
  page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "[]") as { cantidad: number }[], CLAVE_CARRITO);

test.describe("E2E · SIN_STOCK, PRODUCTO_NO_DISPONIBLE y tope de 20 piezas en pantalla (B2 T7)", () => {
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

  test("la última pieza se vende antes de confirmar: mensaje de SIN_STOCK, sin pedido y el carrito al día", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 1 });
    const email = `${MARCA}-sin-stock@saskesita.test`;
    await sembrarUnaVez(page, [articulo(v.varianteId, 300, { stockMax: 1 })]);
    await page.goto("/checkout");
    await llenarDatos(page, email);
    const boton = page.getByRole("button", { name: "Confirmar pedido" });
    await expect(boton).toBeEnabled();

    // Otra clienta se lleva la última pieza.
    const { error } = await admin().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
    });
    expect(error).toBeNull();
    await marcarCasillasLegales(page);
    await boton.click();

    await expect(page.getByText(mensajeDeError("SIN_STOCK"))).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: `${NOMBRE} se agotó y la quitamos de tu carrito.` })).toBeVisible();
    expect(await pedidosDe(email)).toBe(0);
    expect(await carritoGuardado(page)).toEqual([]);
  });

  test("el producto se desactiva antes de confirmar: mensaje de PRODUCTO_NO_DISPONIBLE y sin pedido", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const email = `${MARCA}-no-disponible@saskesita.test`;
    await sembrarUnaVez(page, [articulo(v.varianteId, 300)]);
    await page.goto("/checkout");
    await llenarDatos(page, email);
    const boton = page.getByRole("button", { name: "Confirmar pedido" });
    await expect(boton).toBeEnabled();

    await sql("update public.productos set estado = 'inactivo' where id = $1", [v.productoId]);
    await marcarCasillasLegales(page);
    await boton.click();

    await expect(page.getByText(mensajeDeError("PRODUCTO_NO_DISPONIBLE"))).toBeVisible();
    await expect(
      page.getByRole("status").filter({ hasText: `${NOMBRE} ya no está disponible y la quitamos de tu carrito.` }),
    ).toBeVisible();
    expect(await pedidosDe(email)).toBe(0);
  });

  test("un carrito de 21 piezas queda en 20 con aviso, «+» no suma y la petición forzada da LIMITE_PIEZAS_EXCEDIDO", async ({ page }) => {
    const v = await crearVariante({ precio: 100, stock: 30 });
    const email = `${MARCA}-tope-piezas@saskesita.test`;
    await sembrarUnaVez(page, [articulo(v.varianteId, 100, { cantidad: 21, stockMax: 30 })]);
    await page.goto("/carrito");

    const aviso = page.getByRole("status").filter({ hasText: "Cada pedido puede llevar hasta 20 piezas." });
    await expect(aviso).toBeVisible();
    await expect(page.getByText("Subtotal (20 artículos)")).toBeVisible();
    expect((await carritoGuardado(page))[0].cantidad).toBe(20);
    await page.getByRole("button", { name: `Agregar una unidad de ${NOMBRE}` }).click();
    await expect(page.getByText("Subtotal (20 artículos)")).toBeVisible();
    await expect(aviso).toBeVisible();

    await page.goto("/checkout");
    await llenarDatos(page, email);
    const boton = page.getByRole("button", { name: "Confirmar pedido" });
    await expect(boton).toBeEnabled();

    // La pantalla ya no deja pasar de 20: se fuerza la petición de la acción con 21.
    let forzada = false;
    await page.route("**/checkout", async (route) => {
      const req = route.request();
      const cuerpo = req.postData() ?? "";
      if (req.method() === "POST" && req.headers()["next-action"] && cuerpo.includes('"cantidad":20')) {
        forzada = true;
        await route.continue({ postData: cuerpo.replace('"cantidad":20', '"cantidad":21') });
      } else {
        await route.continue();
      }
    });
    await marcarCasillasLegales(page);
    await boton.click();

    await expect(page.getByText(mensajeDeError("LIMITE_PIEZAS_EXCEDIDO"))).toBeVisible();
    expect(forzada).toBe(true);
    expect(await pedidosDe(email)).toBe(0);
  });

  test("ficha con el pedido ya en 20 piezas: aviso del tope y sin «¡Agregado!»", async ({ page }) => {
    const lleno = await crearVariante({ precio: 100, stock: 30 });
    const otra = await crearVariante({ precio: 200, stock: 5 });
    await sembrarUnaVez(page, [articulo(lleno.varianteId, 100, { cantidad: 20, stockMax: 30 })]);
    await page.goto(`/producto/${await slugDe(otra.productoId)}`);
    await agregarEnFicha(page);

    await expect(page.getByRole("status").filter({ hasText: "Cada pedido puede llevar hasta 20 piezas." })).toBeVisible();
    await expect(page.getByText("¡Agregado al carrito!")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /¡Agregado!/ })).toHaveCount(0);
    const guardado = await carritoGuardado(page);
    expect(guardado).toHaveLength(1);
    expect(guardado[0].cantidad).toBe(20);
  });

  test("ficha con todas las piezas en existencia ya en el carrito: lo dice y no «¡Agregado!»", async ({ page }) => {
    const v = await crearVariante({ precio: 300, stock: 1 });
    await sembrarUnaVez(page, [articulo(v.varianteId, 300, { stockMax: 1 })]);
    await page.goto(`/producto/${await slugDe(v.productoId)}`);
    await agregarEnFicha(page);

    await expect(
      page.getByRole("status").filter({ hasText: "Ya tienes en tu carrito todas las piezas disponibles." }),
    ).toBeVisible();
    await expect(page.getByText("¡Agregado al carrito!")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /¡Agregado!/ })).toHaveCount(0);
    expect((await carritoGuardado(page))[0].cantidad).toBe(1);
  });
});

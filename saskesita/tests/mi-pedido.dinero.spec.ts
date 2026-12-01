/**
 * E2E de «Mi pedido» (fase 3g; spec §3.8, §4 y §5) contra la Supabase LOCAL:
 * el checkout termina en /pedido/<numero> con la cookie del enlace, el enlace
 * del correo abre el pedido sin dejar el token en la URL, la clienta sube su
 * comprobante, /confirmacion responde 307 y cada estado pasa axe (sin
 * violaciones critical ni serious). Proyecto `dinero` (sin sesión). Limpia por MARCA.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg, pedidoConToken, rpcServidor } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from(randomUUID()),
]);

/** Gate de accesibilidad: sin violaciones critical ni serious (WCAG 2.0 A/AA y 2.2 AA). */
async function pasaAxe(page: Page, estado: string) {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  const graves = r.violations
    .filter((v) => v.impact === "critical" || v.impact === "serious")
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
  expect(graves, `axe en ${estado}`).toEqual([]);
}

/**
 * En local todas las peticiones del navegador salen de la misma IP, así que los
 * límites por IP de 3g (p. ej. `codigo:<ip>`, 5 cada 15 min) se gastarían entre
 * corridas seguidas (Tareas 11, 12, 13 y 15) y el e2e fallaría por azar. Se
 * vacían solo esos contadores antes de cada prueba; los topes por pago y la
 * cuota global (`subida:`, `subidas:`) no se tocan.
 */
async function limpiarLimitesIp() {
  await consultaPg("delete from public.rate_limits where split_part(clave, ':', 1) = any($1::text[])", [
    ["enlace", "subir", "confirmar", "codigo", "canje", "reenviar"],
  ]);
}

test.describe("E2E · «Mi pedido» (3g)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.beforeEach(limpiarLimitesIp);
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("tras el checkout llega a /pedido/<numero> con su línea de tiempo y los datos para pagar", async ({ page }) => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    await page.addInitScript(
      ([clave, art]) => window.localStorage.setItem(clave as string, JSON.stringify([art])),
      [CLAVE_CARRITO, {
        varianteId: v.varianteId, slug: `${MARCA}-e2e`, nombre: "Producto E2E Mi pedido", categoria: "Figura",
        emoji: "🎎", varianteDesc: null, precio: 850, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50,
      }] as const,
    );
    await page.goto("/checkout");
    await page.getByPlaceholder("Tu nombre completo").fill("QA Mi pedido");
    await page.getByPlaceholder("correo@ejemplo.com").fill(`${MARCA}-mp1@saskesita.test`);
    await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
    await page.getByPlaceholder("Acapulco").fill("Acapulco");
    await page.getByPlaceholder("Guerrero").fill("Guerrero");
    await page.getByPlaceholder("39300").fill("39300");
    await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
    await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await page.waitForURL(/\/pedido\/SK-\d+$/, { timeout: 20_000 });
    const numero = page.url().split("/").pop()!;
    const principal = page.getByRole("main");
    await expect(principal.getByRole("heading", { name: `Pedido #${numero}`, level: 1 })).toBeVisible();
    await expect(principal.locator('[aria-current="step"]')).toContainText("Esperando tu pago");
    await expect(principal.getByRole("heading", { name: "Lo que sigue" })).toBeVisible();
    await expect(principal.getByRole("heading", { name: "Completa tu transferencia" })).toBeVisible();
    await expect(principal.getByRole("button", { name: "Subir comprobante" })).toBeVisible();
    await expect(principal.getByRole("button", { name: /Imprimir \/ Descargar ticket/ })).toBeVisible();
    // El ticket imprimible (oculto en pantalla, en un portal fuera de <main>)
    // lleva el número y «No es comprobante fiscal», también para la invitada.
    const ticket = page.locator("#ticket-imprimible");
    await expect(ticket).toContainText(numero);
    await expect(ticket).toContainText("No es comprobante fiscal");
    // Por enlace no se muestra la calle (spec §3.4), ni en la pantalla ni en el ticket.
    await expect(principal.getByText("Calle de Prueba 1")).toHaveCount(0);
    await expect(ticket).not.toContainText("Calle de Prueba 1");
    await pasaAxe(page, "esperando tu pago");
  });

  test("el enlace del correo abre el pedido sin dejar el token en la URL y la clienta sube su comprobante", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));

    await page.locator('input[type="file"]').first().setInputFiles({
      name: "comprobante.png", mimeType: "image/png", buffer: PNG,
    });
    await expect(page.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { name: "Comprobante en revisión" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/tu pedido ya no vence/)).toBeVisible();
    // Con el comprobante en revisión la clienta ya pagó: no se le repite «Por pagar ahora» (F12).
    await expect(page.getByRole("main").getByText("Por pagar ahora")).toHaveCount(0);
    const filas = await consultaPg("select 1 from public.comprobantes where pago_id = $1", [p.pagoId]);
    expect(filas).toHaveLength(1);
    await pasaAxe(page, "comprobante en revisión");

    // Pagó en dos transferencias (spec §10, caso 3): agrega otro comprobante a la misma ronda.
    await expect(page.getByRole("button", { name: "Agregar otro comprobante" })).toBeVisible();
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "comprobante-2.png", mimeType: "image/png",
      buffer: Buffer.concat([PNG.subarray(0, 8), Buffer.from(randomUUID())]),
    });
    await expect
      .poll(async () => (await consultaPg("select 1 from public.comprobantes where pago_id = $1", [p.pagoId])).length, {
        timeout: 15_000,
      })
      .toBe(2);
  });

  test("un archivo que no es lo que dice ser se rechaza con un mensaje claro", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "comprobante.png", mimeType: "image/png", buffer: Buffer.from("esto no es una imagen"),
    });
    await expect(page.getByRole("alert").filter({ hasText: "No pudimos leer ese archivo" })).toBeVisible({ timeout: 15_000 });
    const filas = await consultaPg("select 1 from public.comprobantes where pago_id = $1", [p.pagoId]);
    expect(filas).toHaveLength(0);
  });

  test("si se cae la conexión al subir, avisa con un mensaje claro y deja volver a intentar", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    // Residual 4 (P4): una Server Action que rechaza (red caída, origen ajeno) no debe
    // dejar el botón en «Subiendo…» ni mostrar un código crudo.
    await page.route("**/pedido/**", (ruta) =>
      ruta.request().headers()["next-action"] ? ruta.abort("failed") : ruta.continue(),
    );
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "comprobante.png", mimeType: "image/png", buffer: PNG,
    });
    await expect(page.getByRole("alert").filter({ hasText: "No pudimos completar la acción" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Subir comprobante" })).toBeEnabled();
    const filas = await consultaPg("select 1 from public.comprobantes where pago_id = $1", [p.pagoId]);
    expect(filas).toHaveLength(0);
  });

  test("/confirmacion responde 307 a /pedido conservando el query sin el correo", async ({ request }) => {
    const r = await request.get("/confirmacion/SK-01023?status=approved&email=x%40y.test", { maxRedirects: 0 });
    expect(r.status()).toBe(307);
    const destino = new URL(r.headers()["location"], "http://localhost:3000");
    expect(destino.pathname + destino.search).toBe("/pedido/SK-01023?status=approved");
  });

  test("sin enlace ni sesión ofrece recuperar el enlace", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/pedido/${p.numero}`);
    await expect(page.getByRole("link", { name: "Recuperar mi enlace" })).toHaveAttribute(
      "href", `/pedido/recuperar?numero=${p.numero}`,
    );
    await expect(page.getByText(p.email)).toHaveCount(0);
    await pasaAxe(page, "sin acceso");
  });
});

test.describe("E2E · recuperar el pedido (3g)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.beforeEach(limpiarLimitesIp);
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("un enlace revocado lleva a recuperar, sin datos del pedido", async ({ page }) => {
    const p = await pedidoConToken();
    await rpcServidor("revocar_acceso", { p_token: p.token });
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(/\/pedido\/recuperar\?motivo=vencido$/);
    await expect(page.getByRole("heading", { name: "Recupera tu pedido", level: 1 })).toBeVisible();
    await expect(page.getByText(/Tu enlace ya no funciona/)).toBeVisible();
    await expect(page.getByText(p.email)).toHaveCount(0);
    await pasaAxe(page, "enlace vencido");
  });

  test("número + correo + código abren el pedido con una recarga dura", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto("/pedido/recuperar");
    await page.getByLabel("Número de pedido").fill(p.numero);
    await page.getByLabel("Correo de tu pedido").fill(p.email);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page.getByRole("status")).toContainText("Si los datos coinciden, te enviamos un código a tu correo.");
    await pasaAxe(page, "recuperar: código");

    // El código del correo no se puede leer (en la BD solo vive su hash): se
    // espera a que el after() de la acción lo emita y se pide uno nuevo con
    // service role, que invalida el anterior (3c).
    await expect
      .poll(async () =>
        (await consultaPg<{ n: number }>(
          "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = 'recuperar_enlace'",
          [p.id],
        ))[0].n,
      )
      .toBe(1);
    const { codigo } = await rpcServidor<{ codigo: string }>("solicitar_codigo", {
      p_numero: p.numero, p_email: p.email,
    });
    await page.getByLabel("Código de 6 dígitos").fill(codigo);
    await page.getByRole("button", { name: "Ver mi pedido" }).click();
    await page.waitForURL(new RegExp(`/pedido/${p.numero}$`));
    await expect(page.getByRole("heading", { name: `Pedido #${p.numero}`, level: 1 })).toBeVisible();
  });

  test("si se cae la conexión al pedir el código, avisa con un mensaje claro y deja reintentar", async ({ page }) => {
    await page.goto("/pedido/recuperar");
    // Residual 4 (P4): la Server Action rechaza (red caída): ni botón colgado ni código crudo.
    await page.route("**/pedido/**", (ruta) =>
      ruta.request().headers()["next-action"] ? ruta.abort("failed") : ruta.continue(),
    );
    await page.getByLabel("Número de pedido").fill("SK-00001");
    await page.getByLabel("Correo de tu pedido").fill("clienta@ejemplo.test");
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "No pudimos completar la acción" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("button", { name: "Enviarme un código" })).toBeEnabled();
    await page.mouse.move(0, 0); // el hover:opacity-90 del botón (estilo de la casa) baja el contraste solo mientras el cursor está encima
    await pasaAxe(page, "recuperar: error en pantalla");
  });

  test("/pedido y /p van con no-store, no-referrer y noindex", async ({ request }) => {
    for (const ruta of ["/pedido/recuperar", "/p/no-es-un-token"]) {
      const r = await request.get(ruta, { maxRedirects: 0 });
      const h = r.headers();
      expect(h["cache-control"], ruta).toContain("no-store");
      expect(h["referrer-policy"], ruta).toBe("no-referrer");
      expect(h["x-robots-tag"], ruta).toBe("noindex");
    }
  });
});

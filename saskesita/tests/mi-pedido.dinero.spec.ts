/**
 * E2E de «Mi pedido» (fase 3g; spec §3.8, §4 y §5) contra la Supabase LOCAL:
 * el checkout termina en /pedido/<numero> con la cookie del enlace, el enlace
 * del correo abre el pedido sin dejar el token en la URL, la clienta sube su
 * comprobante, /confirmacion responde 307 y cada estado pasa axe (sin
 * violaciones critical ni serious). Proyecto `dinero` (sin sesión). Limpia por MARCA.
 */
import "./helpers/setup-ws";
import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { axeDePagina } from "./helpers/axe";
import { marcarCasillasLegales } from "./helpers/checkout";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearAdmin } from "./helpers/clientes";
import { consultaPg, pedidoConToken, rpcServidor, subirComprobanteDePrueba } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from(randomUUID()),
]);

const MI_PEDIDO = "Mi pedido · Saskesita";
const RECUPERAR = "Recupera tu pedido · Saskesita";
/** Gate de accesibilidad: sin violaciones critical ni serious (WCAG 2.0 A/AA y 2.2 AA), con el título exacto
 *  del estado ya puesto: tras el redirect o el router.refresh() de una acción, el cuerpo nuevo se pinta un
 *  instante antes que el <title> («document-title» parpadeó en B7 T2 y en H1; `tests/helpers/axe.ts`). */
async function pasaAxe(page: Page, titulo: string, estado: string) {
  const r = await axeDePagina(page, titulo, ["wcag2a", "wcag2aa", "wcag22aa"]);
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
    await marcarCasillasLegales(page);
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
    await pasaAxe(page, MI_PEDIDO, "esperando tu pago");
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
    await pasaAxe(page, MI_PEDIDO, "comprobante en revisión");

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
    await pasaAxe(page, MI_PEDIDO, "sin acceso");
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
    await pasaAxe(page, RECUPERAR, "enlace vencido");
  });

  test("número + correo + código abren el pedido con una recarga dura", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto("/pedido/recuperar");
    await page.getByLabel("Número de pedido").fill(p.numero);
    await page.getByLabel("Correo de tu pedido").fill(p.email);
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page.getByRole("status")).toContainText("Si los datos coinciden, te enviamos un código a tu correo.");
    // El botón se desmonta: el foco va al campo del código y el aviso se lee con él (no cae al body).
    await expect(page.getByLabel("Código de 6 dígitos")).toBeFocused();
    await expect(page.getByLabel("Código de 6 dígitos")).toHaveAccessibleDescription(/Si los datos coinciden, te enviamos un código/);
    await pasaAxe(page, RECUPERAR, "recuperar: código");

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
    await pasaAxe(page, RECUPERAR, "recuperar: error en pantalla");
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

test.describe("E2E · elegir y cancelar desde «Mi pedido» (3g)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.beforeEach(limpiarLimitesIp);
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Espera a que el after() de la acción emita su código y pide uno fresco en claro. */
  async function codigoFresco(pedidoId: string, proposito: string, pedir: () => Promise<{ codigo: string }>) {
    await expect
      .poll(async () =>
        (await consultaPg<{ n: number }>(
          "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = $2",
          [pedidoId, proposito],
        ))[0].n,
      )
      .toBeGreaterThan(0);
    return (await pedir()).codigo;
  }

  test("cancelar mi compra por enlace exige el código del correo", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    const principal = page.getByRole("main");
    await expect(principal.getByRole("heading", { name: "Cancelar mi compra" })).toBeVisible();
    await pasaAxe(page, MI_PEDIDO, "cancelar mi compra");

    await principal.getByRole("button", { name: "Cancelar mi compra" }).click();
    await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
    // El botón se desmonta: el foco va al campo del código y el aviso se lee con él (no cae al body).
    await expect(principal.getByLabel("Código de 6 dígitos")).toBeFocused();
    await expect(principal.getByLabel("Código de 6 dígitos")).toHaveAccessibleDescription(
      "Te enviamos un código al correo de tu pedido.",
    );
    const codigo = await codigoFresco(p.id, "cancelar_compra", () =>
      rpcServidor("solicitar_codigo_cancelacion", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    await principal.getByLabel("Código de 6 dígitos").fill(codigo);
    await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
    // Al refrescar, la tarjeta de cancelar desaparece (ya no se puede cancelar):
    // lo que queda es el paso «Cancelado» de la línea de tiempo.
    await expect(principal.locator('[aria-current="step"]')).toContainText("Cancelado", { timeout: 15_000 });
    expect((await consultaPg<{ o: string }>(
      "select cancelado_origen as o from public.pedidos where id = $1", [p.id],
    ))[0].o).toBe("clienta");
    await pasaAxe(page, MI_PEDIDO, "cancelado");
  });

  /** Un pago de $100 de más aprobado por la administradora: deja la compensación `excedente` por elegir (A.5). */
  async function pedidoConExcedente() {
    const p = await pedidoConToken();
    const [{ monto }] = await consultaPg<{ monto: number }>(
      "select monto::float8 as monto from public.pagos where id = $1", [p.pagoId],
    );
    const sub = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
    const reg = await rpcServidor<{ comprobante_id: string }>("registrar_comprobante", {
      p_numero: p.numero, p_token: p.token, p_auth_uid: null, p_ruta: sub.ruta,
      p_sha256: sub.sha256, p_modo: "agregar", p_reemplaza_id: null,
    });
    const jefa = await crearAdmin();
    const { error } = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId, p_comprobante_ids: [reg.comprobante_id], p_monto_recibido: monto + 100,
      p_referencia: `E2E-${MARCA}-${p.numero}`, p_modo: "surtir", p_fecha_transferencia: null,
    });
    expect(error).toBeNull();
    const [comp] = await consultaPg<{ id: string }>(
      "select id from public.compensaciones where pedido_id = $1 and causa = 'excedente'", [p.id],
    );
    return { p, comp };
  }

  test("un pago de más se elige como saldo a favor con código; la invitada ve cómo usarlo", async ({ page }) => {
    const { p, comp } = await pedidoConExcedente();

    await page.goto(`/p/${p.token}`);
    const principal = page.getByRole("main");
    await expect(principal.getByRole("heading", { name: /Tienes \$100\.00 a tu favor/ })).toBeVisible();
    await pasaAxe(page, MI_PEDIDO, "elegir compensación");
    await principal.getByLabel("Saldo a favor en la tienda").check();
    await principal.getByRole("button", { name: "Continuar" }).click();
    // Al pasar de «elegir» a «código» el foco va al campo y el aviso se lee con él (no cae al body).
    await expect(principal.getByLabel("Código de 6 dígitos")).toBeFocused();
    await expect(principal.getByLabel("Código de 6 dígitos")).toHaveAccessibleDescription(/Te enviamos un código al correo de tu pedido/);
    const codigo = await codigoFresco(p.id, "confirmar_compensacion", () =>
      rpcServidor("solicitar_codigo_confirmacion", {
        p_numero: p.numero, p_token: p.token, p_auth_uid: null,
        p_compensacion_id: comp.id, p_opcion: "credito", p_clabe: null,
      }),
    );
    await principal.getByLabel("Código de 6 dígitos").fill(codigo);
    await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
    // Invitada + saldo a favor → queda esperando cuenta (§9.6): la tarjeta lo explica.
    await expect(principal.getByText(/crea una cuenta o inicia sesión con el correo de este pedido/)).toBeVisible({
      timeout: 15_000,
    });
    expect((await consultaPg<{ estado: string }>(
      "select estado from public.compensaciones where id = $1", [comp.id],
    ))[0].estado).toBe("credito_pendiente_cuenta");
    await pasaAxe(page, MI_PEDIDO, "saldo a favor por reclamar");
  });

  test("residual 3: con el código de la compensación ya pedido, se puede pedir otro o cambiar la elección", async ({ page }) => {
    const { p } = await pedidoConExcedente();
    await page.goto(`/p/${p.token}`);
    const principal = page.getByRole("main");
    await principal.getByLabel("Saldo a favor en la tienda").check();
    await principal.getByRole("button", { name: "Continuar" }).click();
    await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();

    await principal.getByRole("button", { name: "Pedir otro código" }).click();
    await expect(principal.getByRole("status").filter({ hasText: "Te enviamos otro código" })).toBeVisible();
    await expect(principal.getByLabel("Código de 6 dígitos")).toHaveValue("");
    // Dos códigos emitidos: el primero quedó invalidado y solo el segundo sirve.
    await expect
      .poll(async () =>
        (await consultaPg<{ n: number; vigentes: number }>(
          `select count(*)::int n, (count(*) filter (where usado_en is null and invalidado_en is null))::int vigentes
             from public.codigos_acceso where pedido_id = $1 and proposito = 'confirmar_compensacion'`,
          [p.id],
        ))[0],
      )
      .toEqual({ n: 2, vigentes: 1 });
    await pasaAxe(page, MI_PEDIDO, "compensación: otro código");

    await principal.getByRole("button", { name: "Cambiar mi elección" }).click();
    await expect(principal.getByLabel("Saldo a favor en la tienda")).toBeChecked();
    await expect(principal.getByLabel("Código de 6 dígitos")).toHaveCount(0);
  });

  test("residual 3 (H7): si el núcleo rechaza tras gastar el código, ofrece pedir otro y no deja atorada a la clienta", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    const principal = page.getByRole("main");
    await principal.getByRole("button", { name: "Cancelar mi compra" }).click();
    await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
    const codigo = await codigoFresco(p.id, "cancelar_compra", () =>
      rpcServidor("solicitar_codigo_cancelacion", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    // Mientras la clienta teclea, el pedido sale a «enviado»: cancelar_por_clienta consume el
    // código y el núcleo responde PEDIDO_CERRADO sin lanzar (el código queda gastado).
    await consultaPg("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-3G' where id = $1", [p.id]);
    await principal.getByLabel("Código de 6 dígitos").fill(codigo);
    await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
    await expect(principal.getByRole("alert")).toContainText("Este pedido ya no permite este cambio.");
    expect((await consultaPg<{ n: number }>(
      "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = 'cancelar_compra' and usado_en is not null",
      [p.id],
    ))[0].n).toBe(1);

    // La salida: un código nuevo, sin recargar la página.
    await principal.getByRole("button", { name: "Pedir otro código" }).click();
    // Con filter: «Mi pedido» trae también las regiones de estado de los botones de copiar (T14).
    await expect(principal.getByRole("status").filter({ hasText: "Te enviamos otro código" })).toBeVisible();
    await expect(principal.getByLabel("Código de 6 dígitos")).toHaveValue("");
    await expect
      .poll(async () =>
        (await consultaPg<{ n: number }>(
          `select count(*)::int n from public.codigos_acceso
            where pedido_id = $1 and proposito = 'cancelar_compra' and usado_en is null and invalidado_en is null`,
          [p.id],
        ))[0].n,
      )
      .toBe(1);
    await pasaAxe(page, MI_PEDIDO, "pedir otro código");
  });

  test("residual 4: si se cae la conexión al cancelar, avisa con un mensaje claro y deja reintentar", async ({ page }) => {
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    const principal = page.getByRole("main");
    await expect(principal.getByRole("button", { name: "Cancelar mi compra" })).toBeVisible();
    await page.route("**/pedido/**", (ruta) =>
      ruta.request().headers()["next-action"] ? ruta.abort("failed") : ruta.continue(),
    );
    await principal.getByRole("button", { name: "Cancelar mi compra" }).click();
    await expect(principal.getByRole("alert")).toContainText("No pudimos completar la acción", { timeout: 15_000 });
    await expect(principal.getByRole("button", { name: "Cancelar mi compra" })).toBeEnabled();
    await page.mouse.move(0, 0); // el hover del botón (estilo de la casa) baja el contraste solo con el cursor encima
    await pasaAxe(page, MI_PEDIDO, "cancelar: error en pantalla");
  });
});

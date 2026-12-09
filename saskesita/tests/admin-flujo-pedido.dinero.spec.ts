/**
 * E2E DINERO · operación ADMIN del ciclo de vida de un pedido (MUTA la BD local).
 *
 * A diferencia de `admin-pedidos.admin.spec.ts` (que solo navega y verifica
 * estructura sin tocar datos), esta suite OPERA de verdad el panel: siembra una
 * variante con `service_role`, crea un pedido real por transferencia desde la
 * UI pública (mismo patrón que `dinero.dinero.spec.ts`), y luego, con la sesión
 * de administradora, aprueba/rechaza el pago en la bandeja de validación y
 * avanza el pedido hasta "enviado" capturando paquetería y guía. Cada paso se
 * verifica en la UI y en la BASE DE DATOS (estado del pedido, estado del pago e
 * inventario: la reserva se materializa al aprobar y se libera al rechazar).
 *
 * Corre en el proyecto Playwright `dinero`, que NO define `storageState` ni
 * depende del proyecto `setup`; por eso la sesión de admin se carga aquí con
 * `test.use` desde `tests/.auth/admin.json` (la guarda `auth.setup.ts`). Si el
 * archivo no existe (setup omitido por falta de QA_ADMIN_*), la suite se salta
 * elegante. También se salta sin credenciales de la Supabase local.
 *
 * Limpia TODO lo suyo por `MARCA` al terminar.
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Browser } from "@playwright/test";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
} from "./helpers/siembra";
import { conComprobante } from "./helpers/pedido-confiable";

const CLAVE_CARRITO = "saskesita_carrito_v1";
const CLAVE_COOKIES = "saskesita_cookies_v1";

// Sesión de administradora guardada por `auth.setup.ts` (mismo archivo que usa
// el proyecto `admin` en playwright.config.ts).
const SESION_ADMIN = "tests/.auth/admin.json";
const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));

// El proyecto `dinero` no define storageState: la cargamos aquí. Si el archivo
// no existe, usamos un estado VACÍO para que Playwright no truene al crear el
// contexto (los tests igualmente se saltan más abajo).
test.use({
  storageState: HAY_SESION_ADMIN
    ? SESION_ADMIN
    : { cookies: [], origins: [] },
});

/** Construye un artículo de carrito (forma de `ArticuloCarrito`). */
function articulo(varianteId: string, precio: number, cantidad: number) {
  return {
    varianteId,
    slug: `${MARCA}-flujo`,
    nombre: "Producto Flujo Admin",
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
 * Crea un pedido REAL por transferencia manual desde la UI pública, en un
 * contexto SIN sesión (el comprador es un invitado; la sesión admin del spec
 * vive en el fixture `page` y no debe contaminar el checkout). Devuelve el
 * número de pedido (`SK-…`).
 */
async function crearPedidoPublico(
  browser: Browser,
  baseURL: string,
  opts: { varianteId: string; precio: number; cantidad: number; email: string },
): Promise<string> {
  const contexto = await browser.newContext({ baseURL, locale: "es-MX" });
  try {
    const pagina = await contexto.newPage();

    // Pre-carga el carrito y pre-acepta las cookies para que el banner no
    // estorbe (mismo truco que `auth.setup.ts`).
    await pagina.addInitScript(
      ([claveCarrito, claveCookies, art]) => {
        window.localStorage.setItem(claveCookies as string, "1");
        window.localStorage.setItem(
          claveCarrito as string,
          JSON.stringify([art]),
        );
      },
      [
        CLAVE_CARRITO,
        CLAVE_COOKIES,
        articulo(opts.varianteId, opts.precio, opts.cantidad),
      ] as const,
    );
    await pagina.goto("/checkout");

    await pagina.getByPlaceholder("Tu nombre completo").fill("QA Flujo Admin");
    await pagina.getByPlaceholder("correo@ejemplo.com").fill(opts.email);
    await pagina
      .getByPlaceholder("Calle, número, colonia")
      .fill("Calle de Prueba 1");
    await pagina.getByPlaceholder("Acapulco").fill("Acapulco");
    await pagina.getByPlaceholder("Guerrero").fill("Guerrero");
    await pagina.getByPlaceholder("39300").fill("39300");
    await pagina
      .getByRole("radio", { name: /Estafeta/ })
      .check({ force: true });
    await pagina
      .getByRole("radio", { name: /Transferencia manual/ })
      .check({ force: true });

    await pagina.getByRole("button", { name: /Confirmar pedido/ }).click();
    await pagina.waitForURL(/\/confirmacion\/SK-\d+/, { timeout: 20_000 });

    const numero = pagina.url().split("/").pop()!;
    expect(numero).toMatch(/^SK-\d+$/);
    return numero;
  } finally {
    await contexto.close();
  }
}

/** Lee del pedido (por número) lo que verifican estas pruebas. */
async function pedidoPorNumero(numero: string): Promise<{
  id: string;
  estado: string;
  paqueteria: string | null;
  guia_tracking: string | null;
} | null> {
  const { data } = await admin()
    .from("pedidos")
    .select("id, estado, paqueteria, guia_tracking")
    .eq("numero", numero)
    .single();
  return data;
}

test.describe("E2E · operación admin del pedido (aprueba/rechaza y envía)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(
    !HAY_SESION_ADMIN,
    "Sin sesión admin (tests/.auth/admin.json): se omite.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("aprobar la transferencia descuenta inventario y el pedido avanza hasta enviado con guía", async ({
    page,
    browser,
  }) => {
    // Recorrido largo (compra pública + 3 acciones de panel): más margen.
    test.setTimeout(150_000);

    const v = await crearVariante({ precio: 780, stock: 10 });
    const baseURL =
      test.info().project.use.baseURL ?? "http://localhost:3000";
    const numero = await crearPedidoPublico(browser, baseURL, {
      varianteId: v.varianteId,
      precio: 780,
      cantidad: 1,
      email: `${MARCA}-flujo@saskesita.test`,
    });

    // BD: el pedido nace esperando su comprobante (0036) con la unidad
    // RESERVADA (aún no vendida: el stock real no baja hasta aprobar el pago).
    // El conComprobante de 3a, más abajo, lo pasa a por_validar antes del panel.
    const antes = await pedidoPorNumero(numero);
    expect(antes).not.toBeNull();
    expect(antes!.estado).toBe("pendiente_pago");
    const invAntes = await inventarioDe(v.varianteId);
    expect(invAntes.stock_actual).toBe(10);
    expect(invAntes.stock_reservado).toBe(1);
    // 0036: el «Aprobar» viejo exige un comprobante en revisión (trg_pagos_guarda).
    const { data: pagoFlujo } = await admin().from("pagos").select("id").eq("pedido_id", antes!.id).single();
    await conComprobante(pagoFlujo!.id as string);

    // Bandeja de validación de pagos: aprobar la transferencia del pedido.
    await page.goto("/panel/validacion-pagos");
    const tarjeta = page
      .getByRole("listitem")
      .filter({ hasText: `Pedido #${numero}` });
    await expect(tarjeta).toBeVisible();
    // El click puede caer ANTES de que el panel hidrate (el onClick aún no
    // existe) y se pierde sin efecto. Reintenta hasta que la acción surta
    // efecto; `validar_pago` es idempotente, un doble click es inocuo.
    await expect(async () => {
      if ((await tarjeta.count()) > 0) {
        await tarjeta
          .getByRole("button", { name: /Aprobar/ })
          .click({ timeout: 2_000 });
      }
      // Al aprobar, la tarjeta sale de la bandeja (router.refresh).
      await expect(tarjeta).toHaveCount(0, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });

    // BD: pedido pagado, pago aprobado y la reserva MATERIALIZADA (10→9, 1→0).
    const pagado = await pedidoPorNumero(numero);
    expect(pagado!.estado).toBe("pagado");
    const { data: pago } = await admin()
      .from("pagos")
      .select("estado")
      .eq("pedido_id", pagado!.id)
      .single();
    expect(pago!.estado).toBe("aprobado");
    const invPagado = await inventarioDe(v.varianteId);
    expect(invPagado.stock_actual).toBe(9);
    expect(invPagado.stock_reservado).toBe(0);

    // UI: el detalle del pedido refleja la insignia "Pagado".
    await page.goto(`/panel/pedidos/${pagado!.id}`);
    await expect(
      page.getByRole("heading", { name: `Pedido #${numero}`, level: 1 }),
    ).toBeVisible();
    await expect(
      page.locator("header").getByText("Pagado", { exact: true }),
    ).toBeVisible();

    // Transición rápida: pagado → en preparación. Con la recarga dura del
    // workaround del bug vercel/next.js#86055 el toast "Estado actualizado" ya
    // no alcanza a verse: verificamos la insignia tras la recarga, reintentando
    // por si el click cae antes de la hidratación.
    await expect(async () => {
      const insignia = page
        .locator("header")
        .getByText("En preparación", { exact: true });
      if ((await insignia.count()) === 0) {
        await page
          .getByRole("button", { name: /En preparación/ })
          .click({ timeout: 2_000 })
          .catch(() => {});
      }
      await expect(insignia).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    const enPreparacion = await pedidoPorNumero(numero);
    expect(enPreparacion!.estado).toBe("en_preparacion");

    // Capturar paquetería + guía: el pedido pasa a "enviado".
    const guia = `${MARCA}-GUIA-001`;
    const acciones = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Acciones", exact: true }),
    });
    await acciones.getByRole("button", { name: /Estafeta/ }).click();
    await acciones.getByPlaceholder(/Número de guía/).fill(guia);
    // Igual que arriba: la recarga dura sustituye al toast "Envío registrado";
    // si el click se pierde pre-hidratación, el formulario conserva los datos
    // y el reintento vuelve a enviarlo.
    await expect(async () => {
      const insignia = page
        .locator("header")
        .getByText("Enviado", { exact: true });
      if ((await insignia.count()) === 0) {
        await acciones
          .getByRole("button", { name: /Marcar como enviado/ })
          .click({ timeout: 2_000 })
          .catch(() => {});
      }
      await expect(insignia).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });

    // BD: enviado, con paquetería y guía persistidas.
    const enviado = await pedidoPorNumero(numero);
    expect(enviado!.estado).toBe("enviado");
    expect(enviado!.paqueteria).toBe("estafeta");
    expect(enviado!.guia_tracking).toBe(guia);
  });

  test("rechazar la transferencia desde el panel viejo avisa y deja el pedido en revisión (0036)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);

    const v = await crearVariante({ precio: 990, stock: 8 });
    const baseURL =
      test.info().project.use.baseURL ?? "http://localhost:3000";
    const numero = await crearPedidoPublico(browser, baseURL, {
      varianteId: v.varianteId,
      precio: 990,
      cantidad: 2,
      email: `${MARCA}-rechazo@saskesita.test`,
    });

    // BD: dos unidades reservadas al crear el pedido.
    const invAntes = await inventarioDe(v.varianteId);
    expect(invAntes.stock_actual).toBe(8);
    expect(invAntes.stock_reservado).toBe(2);

    // 0036: el «Rechazar» viejo ya no cierra el pedido (RECHAZO_SOLO_POR_COMPROBANTE):
    // la tarjeta avisa y el pedido sigue en revisión con su reserva.
    const pedidoAntes = await pedidoPorNumero(numero);
    const { data: pagoRechazo } = await admin()
      .from("pagos")
      .select("id")
      .eq("pedido_id", pedidoAntes!.id)
      .single();
    await conComprobante(pagoRechazo!.id as string);

    await page.goto("/panel/validacion-pagos");
    const tarjeta = page
      .getByRole("listitem")
      .filter({ hasText: `Pedido #${numero}` });
    await expect(tarjeta).toBeVisible();
    // Mismo patrón anti-carrera de hidratación que en "Aprobar".
    await expect(async () => {
      await tarjeta.getByRole("button", { name: /Rechazar/ }).click({ timeout: 2_000 });
      await expect(tarjeta.getByRole("alert")).toContainText(/no se puede rechazar desde aquí/, {
        timeout: 5_000,
      });
    }).toPass({ timeout: 30_000 });

    // BD: nada cambió (pago pendiente, pedido en revisión, 2 piezas apartadas).
    const pedido = await pedidoPorNumero(numero);
    expect(pedido!.estado).toBe("por_validar");
    const { data: pago } = await admin()
      .from("pagos")
      .select("estado")
      .eq("pedido_id", pedido!.id)
      .single();
    expect(pago!.estado).toBe("pendiente");
    const invDespues = await inventarioDe(v.varianteId);
    expect(invDespues.stock_actual).toBe(8);
    expect(invDespues.stock_reservado).toBe(2);
  });
});

/**
 * 3h · Checkout con la tienda encendida (A.3 y A.5; docs/legal §4):
 *  - «Antes de confirmar», la entrega estimada y «Quién te vende» van ANTES del botón;
 *  - las casillas nacen sin marcar, el error va junto a cada una y pasan axe;
 *  - con preventa y saldo aparece la casilla de la pena; con todo aceptado se
 *    crea el pedido y guarda las aceptaciones;
 *  - B2 T8: contra entrega con punto y WhatsApp, con los textos de §4.1 y §4.2.
 * Corre solo con PRUEBA_ENCENDIDO=1 (ver playwright.config.ts).
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { Client } from "pg";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apagarTienda, encenderTienda, PROVEEDOR_PRUEBA, revalidarConfig } from "./helpers/encendido";
import { DB_URL } from "./helpers/limpieza";
import { asegurarConfig, crearVariante, limpiarTodo, telefonoPrueba } from "./helpers/siembra";

async function sql<T = Record<string, unknown>>(texto: string, valores: unknown[] = []): Promise<T[]> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    return (await c.query(texto, valores)).rows as T[];
  } finally {
    await c.end();
  }
}

const CLAVE_CARRITO = "saskesita_carrito_v1";

test.describe.configure({ mode: "serial" });

function articulo(varianteId: string, precio: number, extra: Record<string, unknown> = {}) {
  return {
    varianteId, slug: `${MARCA}-legal`, nombre: "Producto legal", categoria: "Figura", emoji: "🎎",
    varianteDesc: null, precio, esPreventa: false, anticipoPct: null, cantidad: 1, stockMax: 50, ...extra,
  };
}

async function alCheckout(page: Page, arts: unknown[], email: string) {
  await page.addInitScript(
    ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify(a)),
    [CLAVE_CARRITO, arts] as const,
  );
  await page.goto("/checkout");
  await page.getByPlaceholder("Tu nombre completo").fill("QA Legal");
  await page.getByPlaceholder("correo@ejemplo.com").fill(email);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
}

async function vaAntesQue(a: Locator, b: Locator): Promise<boolean> {
  const otro = await b.elementHandle();
  return a.evaluate((x, y) => Boolean(y && x.compareDocumentPosition(y as Node) & Node.DOCUMENT_POSITION_FOLLOWING), otro);
}

async function sinCriticos(page: Page) {
  const axe = await new AxeBuilder({ page }).include("form").withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze();
  expect(axe.violations.filter((x) => x.impact === "critical" || x.impact === "serious")).toEqual([]);
}

test.describe("E2E · checkout legal con la tienda encendida (3h)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("antes del botón: «Antes de confirmar», la entrega estimada y quién te vende", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await alCheckout(page, [articulo(v.varianteId, 500)], `${MARCA}-legal1@saskesita.test`);
    const boton = page.getByRole("button", { name: /Confirmar pedido/ });
    const bloque = page.getByRole("heading", { name: "Antes de confirmar" });
    const entrega = page.getByText(/^Entrega estimada: entre el .+ con Estafeta\.$/);
    const vendedor = page.getByText(PROVEEDOR_PRUEBA.nombre_comercial).first();
    await expect(bloque).toBeVisible();
    await expect(entrega).toBeVisible();
    await expect(vendedor).toBeVisible();
    await expect(page.getByText("Por ahora la tienda no emite factura (CFDI).")).toBeVisible();
    expect(await vaAntesQue(bloque, boton)).toBe(true);
    expect(await vaAntesQue(entrega, boton)).toBe(true);
    expect(await vaAntesQue(vendedor, boton)).toBe(true);
    for (const nombre of [/Leí y acepto los Términos/, /Leí el Aviso de privacidad/]) {
      await expect(page.getByRole("checkbox", { name: nombre })).not.toBeChecked();
    }
  });

  test("sin casillas no se crea el pedido; el error va junto a cada casilla y pasa axe", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await alCheckout(page, [articulo(v.varianteId, 500)], `${MARCA}-legal2@saskesita.test`);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();

    await expect(page.getByText("Para continuar, acepta los Términos y la Política de cancelaciones.")).toBeVisible();
    await expect(page.getByText("Para continuar, confirma que leíste el Aviso de privacidad.")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /Leí y acepto los Términos/ })).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByRole("checkbox", { name: /Leí y acepto los Términos/ })).toBeFocused();
    expect(page.url()).toMatch(/\/checkout$/);

    await sinCriticos(page);

    // AA: al marcar una casilla su error se va en el acto, sin esperar otro envío.
    const terminos = page.getByRole("checkbox", { name: /Leí y acepto los Términos/ });
    await terminos.check();
    await expect(terminos).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Para continuar, acepta los Términos y la Política de cancelaciones.")).toBeHidden();
    await expect(page.getByText("Para continuar, confirma que leíste el Aviso de privacidad.")).toBeVisible();
    const privacidad = page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ });
    await privacidad.check();
    await expect(privacidad).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Para continuar, confirma que leíste el Aviso de privacidad.")).toBeHidden();
  });

  test("preventa con saldo: casilla de la pena, axe con ella visible y, con todo aceptado, se guardan las aceptaciones", async ({ page }) => {
    const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30 });
    const fecha = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    await alCheckout(
      page,
      [articulo(v.varianteId, 1000, { esPreventa: true, anticipoPct: 30, stockMax: 99, fechaEstimada: fecha })],
      `${MARCA}-legal3@saskesita.test`,
    );
    const pena = page.getByRole("checkbox", { name: /Acepto las condiciones de mi preventa/ });
    await expect(pena).toBeVisible();
    await expect(pena).not.toBeChecked();
    // B2 T8 (A/H10; docs/legal §4.1): con preventa y CP de Acapulco, la contra
    // entrega queda bloqueada con el texto legal (sin Mercado Pago en fase 1).
    await expect(page.getByRole("radio", { name: /Pago contra entrega/ })).toBeDisabled();
    await expect(page.getByText("Las preventas se apartan con anticipo por transferencia.", { exact: true })).toBeVisible();
    // H3 (preflight): el control del anticipo y la casilla de la pena también pasan axe.
    await sinCriticos(page);

    await page.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
    await page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
    const errorPena = page.getByText("Para apartar tu preventa, acepta sus condiciones.");
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(errorPena).toBeVisible();
    // AA: marcarla limpia su error en el acto.
    await pena.check();
    await expect(pena).not.toHaveAttribute("aria-invalid", "true");
    await expect(errorPena).toBeHidden();

    // Fix ronda 1: la casilla vale para las cifras que leyó. Si cambia el anticipo
    // (a mano o con «Pagar completo») se desmarca y se limpia su error; si el saldo
    // llega a 0 y vuelve, reaparece sin marcar.
    const anticipo = page.getByLabel(/Anticipo de hoy/);
    await anticipo.fill("400");
    await expect(pena).not.toBeChecked();
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await expect(errorPena).toBeVisible();
    await anticipo.fill("350");
    await expect(errorPena).toBeHidden();
    await pena.check();
    await page.getByRole("button", { name: "Pagar completo" }).click();
    await expect(pena).toBeHidden();
    await anticipo.fill("300");
    await expect(pena).toBeVisible();
    await expect(pena).not.toBeChecked();

    await pena.check();
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data } = await admin()
      .from("pedidos")
      .select("acepto_terminos_en, acepto_pena_preventa_en")
      .eq("numero", numero)
      .single();
    expect(data?.acepto_terminos_en).not.toBeNull();
    expect(data?.acepto_pena_preventa_en).not.toBeNull();
  });

  test("B2 T8 (A/H5, A/H10; F6/5): contra entrega con punto y WhatsApp — textos de §4.1 y §4.2 y el pedido se crea", async ({ page }) => {
    const v = await crearVariante({ precio: 650, stock: 5 });
    const email = `${MARCA}-legal-contra-entrega@saskesita.test`;
    await alCheckout(page, [articulo(v.varianteId, 650)], email);

    // §4.1: los textos de las formas de pago, con la tienda encendida.
    await expect(
      page.getByText(
        "Al confirmar te damos los datos de la cuenta. Tienes 48 horas para pagar y subir tu comprobante en «Mi pedido»; te lo recordamos 24 horas antes de que venza. Nosotros no cobramos comisión; tu banco podría cobrarte la suya.",
      ),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Apartamos tu pedido 72 horas corridas, fines de semana incluidos. Coordinamos por WhatsApp y pagas al recibir, solo en efectivo.",
      ),
    ).toBeVisible();
    await expect(page.getByText("Hoy pagas: $850.00.")).toBeVisible();

    await page.getByRole("radio", { name: /Pago contra entrega/ }).check({ force: true });
    await page.getByLabel("Punto de entrega").selectOption("Galerías Diana");
    await expect(
      page.getByText("Te escribimos por WhatsApp para acordar día y hora dentro de las 72 horas de tu apartado."),
    ).toBeVisible();
    // §4.2: con contra entrega no se paga hoy, sino al recibir, en efectivo (sin envío: $650).
    await expect(page.getByText("Pagas al recibir, en efectivo: $650.00.")).toBeVisible();
    await expect(page.getByText(/^Hoy pagas/)).toHaveCount(0);
    await expect(page.getByText("A pagar hoy", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Pagas al recibir, en efectivo:", { exact: true })).toBeVisible();
    await expect(page.getByText("Tu pedido quedará apartado 72 horas corridas.")).toBeVisible();

    await page.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
    await page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
    const tel = telefonoPrueba();
    await page.getByRole("textbox", { name: "Teléfono (WhatsApp)" }).fill(`+52 ${tel}`);
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data } = await admin()
      .from("pedidos")
      .select("metodo_pago, telefono, total, direccion_envio, acepto_terminos_en")
      .eq("numero", numero)
      .single();
    expect(data).toMatchObject({ metodo_pago: "contra_entrega", telefono: tel, total: 650 });
    expect((data!.direccion_envio as { punto_entrega?: string }).punto_entrega).toBe("Galerías Diana");
    expect(data!.acepto_terminos_en).not.toBeNull();
  });

  test("B2 T10 (A/H14; inv F6/4): el ticket de «Mi pedido» enlaza la versión aceptada de los Términos y dice cuándo se aceptaron", async ({ page }) => {
    const v = await crearVariante({ precio: 500, stock: 5 });
    await alCheckout(page, [articulo(v.varianteId, 500)], `${MARCA}-legal-ticket@saskesita.test`);
    await page.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
    await page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
    await page.getByRole("button", { name: /Confirmar pedido/ }).click();
    await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
    const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
    const { data } = await admin().from("pedidos").select("version_terminos").eq("numero", numero).single();
    const version = data!.version_terminos as string;
    expect(version).toBeTruthy();

    // El ticket va oculto en pantalla (solo se imprime): se revisa su contenido, no su visibilidad.
    const ticket = page.locator("#ticket-imprimible");
    const enlace = ticket.locator(`a[href$="/legal/terminos?v=${encodeURIComponent(version)}"]`);
    await expect(enlace).toHaveCount(1);
    await expect(enlace).toContainText(`/legal/terminos?v=${encodeURIComponent(version)}`);
    await expect(ticket).toContainText(`Términos aceptados: versión ${version} del `);
    await expect(ticket).toContainText("aceptados el");
  });

  test("B2 T7 (A/H1): el anticipo cambia antes de confirmar → aviso, casilla 2 desmarcada y sin pedido; al volver a marcarla se crea con el anticipo nuevo", async ({ page }) => {
    // Modo «retener»: sin la casilla 2, crear_pedido no aparta la preventa.
    const [previa] = await sql<{ valor: unknown }>("select valor from public.configuracion where clave = 'preventa_no_liquidada'");
    await sql("update public.configuracion set valor = '\"retener\"'::jsonb where clave = 'preventa_no_liquidada'");
    await revalidarConfig();
    try {
      const v = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30 });
      const fecha = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
      const email = `${MARCA}-legal-anticipo@saskesita.test`;
      await alCheckout(
        page,
        [articulo(v.varianteId, 1000, { esPreventa: true, anticipoPct: 30, stockMax: 99, fechaEstimada: fecha })],
        email,
      );
      const boton = page.getByRole("button", { name: "Confirmar pedido" });
      await expect(boton).toBeEnabled();
      await expect(page.getByText("mínimo $300.00 · hasta $1,000.00")).toBeVisible();
      const pena = page.getByRole("checkbox", { name: /Acepto las condiciones de mi preventa/ });
      await page.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
      await pena.check();
      await page.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();

      await sql("update public.productos set anticipo_pct = 40 where id = $1", [v.productoId]);
      await boton.click();

      await expect(page.getByText(/^El anticipo de .+ cambió; revisa tu resumen antes de confirmar\.$/)).toBeVisible();
      await expect(page.getByText("mínimo $400.00 · hasta $1,000.00")).toBeVisible();
      // La casilla 2 vale para las cifras que leyó: con el anticipo nuevo se desmarca.
      await expect(pena).not.toBeChecked();
      const { count } = await admin().from("pedidos").select("id", { count: "exact", head: true }).eq("email", email);
      expect(count).toBe(0);

      await pena.check();
      await boton.click();
      await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 20_000 });
      const numero = decodeURIComponent(page.url().split("/").pop()!.split("?")[0]);
      const { data } = await admin()
        .from("pedidos")
        .select("acepto_pena_preventa_en, pedido_items(anticipo_monto, anticipo_minimo)")
        .eq("numero", numero)
        .single();
      const renglon = (data!.pedido_items as { anticipo_monto: number; anticipo_minimo: number }[])[0];
      expect(Number(renglon.anticipo_minimo)).toBe(400);
      expect(Number(renglon.anticipo_monto)).toBe(400);
      expect(data!.acepto_pena_preventa_en).not.toBeNull();
    } finally {
      await sql("update public.configuracion set valor = $1::jsonb where clave = 'preventa_no_liquidada'", [
        JSON.stringify(previa?.valor ?? "saldo_a_favor"),
      ]);
      await revalidarConfig();
    }
  });
});

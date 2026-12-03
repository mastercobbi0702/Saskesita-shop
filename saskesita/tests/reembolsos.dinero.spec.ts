/**
 * E2E · «Reembolsos y créditos» (3j, spec §8.2). Lectura: la pestaña, la
 * tarjeta con su motivo y monto, la CLABE enmascarada y axe sin violaciones.
 * La Tarea 7 agrega aquí el flujo completo del reembolso.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { sql } from "./helpers/pedido-y-pago";
import {
  aPorTransferir,
  CLABE_PRUEBA,
  compensacionEsperando,
  pedidoEntregado,
  propuestaRetraso,
} from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Reembolsos y créditos", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("Esperando elección muestra la tarjeta de la cancelación con su motivo", async ({ page }) => {
    const { p } = await compensacionEsperando(jefa);
    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("link", { name: "Esperando elección" })).toHaveAttribute("aria-current", "page");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText("Cancelamos un pedido pagado");
    await expect(tarjeta).toContainText("Esperando su elección");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Por transferir enseña solo los últimos 4 dígitos de la CLABE", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 455);
    await aPorTransferir(jefa, compensacionId);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("terminada en 7899");
    await expect(tarjeta).toContainText("Ana Pérez");
    await expect(page.locator("main")).not.toContainText(CLABE_PRUEBA);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Las ocho pestañas cargan sin error y una página basura cae en la primera", async ({ page }) => {
    for (const pestana of [
      "por-transferir", "esperando-eleccion", "propuestas", "creditos-pendientes",
      "por-atender", "sistema-anterior", "devoluciones", "historial",
    ]) {
      const r = await page.goto(`/panel/reembolsos?pestana=${pestana}`);
      expect(r?.status(), pestana).toBe(200);
      await expect(page.getByRole("heading", { name: "Reembolsos y créditos" }), pestana).toBeVisible();
      await expect(page.getByText("No se pudo cargar esta lista"), pestana).toHaveCount(0);
    }
    const r = await page.goto("/panel/reembolsos?pestana=historial&pagina=Infinity");
    expect(r?.status()).toBe(200);
    await expect(page.getByText("No se pudo cargar esta lista")).toHaveCount(0);
  });

  test("flujo del reembolso: elección por WhatsApp, CLABE, comprobante y transferido", async ({ page, context }) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { p, compensacionId } = await compensacionEsperando(jefa, 470);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    const esperando = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await esperando.getByText("Registrar lo que eligió por WhatsApp").click();
    await esperando.getByLabel("Lo que eligió").selectOption("reembolso");
    await esperando.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
    await esperando.getByLabel("Titular de la cuenta").fill("Ana Pérez");
    await esperando.getByLabel("Banco").fill("BBVA");
    await esperando.getByLabel(/El mensaje vino del teléfono del pedido/).check();
    await esperando.getByLabel("Nota: qué te escribió y cuándo").fill("Me escribió hoy por WhatsApp pidiendo su dinero");
    await esperando.getByRole("button", { name: "Registrar elección" }).click();
    await expect(esperando).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const porTransferir = page.getByRole("article", { name: `Pedido #${p.numero}` });
    // Por WhatsApp se esperan 24 h (§3.6).
    await expect(porTransferir.getByRole("button", { name: "Marcar transferido" })).toBeDisabled();
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [
      compensacionId,
    ]);
    await page.reload();
    await page.waitForLoadState("networkidle");

    await porTransferir.getByRole("button", { name: "Mostrar CLABE" }).click();
    await expect(porTransferir.getByText(CLABE_PRUEBA, { exact: true })).toBeVisible();
    await porTransferir.getByRole("button", { name: "Copiar CLABE" }).click();
    await expect(porTransferir.getByRole("button", { name: "Copiada ✓" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CLABE_PRUEBA);

    await porTransferir.getByLabel("Clave de rastreo o referencia").fill("BNET01234567");
    await porTransferir
      .getByLabel("Comprobante de la transferencia (opcional)")
      .setInputFiles({ name: "spei.png", mimeType: "image/png", buffer: PNG_1X1 });
    await porTransferir.getByRole("button", { name: "Marcar transferido" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect(porTransferir).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=historial&pedido=${p.id}`);
    const historial = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(historial).toContainText("Transferido");
    await expect(historial).toContainText("referencia BNET01234567");
    await expect(historial).toContainText("con comprobante");
    const objetos = await sql<{ name: string }>(
      "select name from storage.objects where bucket_id = 'reembolsos' and name like $1",
      [`${compensacionId}/%`],
    );
    expect(objetos.map((o) => o.name)).toEqual([expect.stringMatching(new RegExp(`^${compensacionId}/[0-9a-f-]{36}\\.png$`))]);
  });

  test("pagó con Mercado Pago: la elección no pide CLABE y la BD lo deja por Mercado Pago", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 430);
    await sql("update public.pagos set tipo = 'mercadopago' where pedido_id = $1", [p.id]);
    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    const esperando = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await esperando.getByText("Registrar lo que eligió por WhatsApp").click();
    await esperando.getByLabel("Lo que eligió").selectOption("reembolso");
    // La BD no guarda CLABE en un pedido de Mercado Pago (D12): el formulario no la pide ni promete guardarla.
    await expect(esperando.getByLabel("CLABE (18 dígitos)")).toHaveCount(0);
    await expect(esperando.getByLabel(/Devolver por Mercado Pago/)).toHaveCount(0);
    // La nota no se purga (constancia): la CLABE se queda en el chat, como promete la política (6.7).
    await expect(esperando).toContainText("no la anotes aquí");
    await expect(esperando).not.toContainText("anota la CLABE en la nota");
    await esperando.getByLabel(/El mensaje vino del teléfono del pedido/).check();
    await esperando.getByLabel("Nota: qué te escribió y cuándo").fill("Pidió su dinero por WhatsApp");
    await esperando.getByRole("button", { name: "Registrar elección" }).click();
    await expect(esperando).toHaveCount(0);
    const [d] = await sql<{ estado: string; medio_devolucion: string }>(
      "select estado, medio_devolucion from public.compensaciones where id = $1",
      [compensacionId],
    );
    expect(d).toMatchObject({ estado: "por_transferir", medio_devolucion: "mercadopago" });
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [compensacionId])).toHaveLength(0);
  });

  test("una propuesta de retraso confirmada pasa a Esperando elección", async ({ page }) => {
    await aceptarConfirmaciones(page);
    const { p } = await propuestaRetraso(jefa);
    await page.goto(`/panel/reembolsos?pestana=propuestas&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("Sale sola el");
    await tarjeta.getByLabel("Confirmar esta propuesta").check();
    await page.getByRole("button", { name: "Confirmar las seleccionadas" }).click();
    await expect(tarjeta).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText("Retraso de más de 90 días");
  });

  test("el sistema anterior se confirma con «Ya lo reembolsé por fuera»", async ({ page }) => {
    await aceptarConfirmaciones(page);
    const p = await pedidoEntregado(jefa, 333);
    // creado_en antiguo: la lista va por antigüedad y la prueba no depende de lo que haya en la base.
    await sql("update public.pedidos set requiere_reembolso = true, creado_en = '2000-01-01' where id = $1", [p.id]);
    await page.goto("/panel/reembolsos?pestana=sistema-anterior");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await tarjeta.getByText("Registrar compensación").click();
    await expect(tarjeta.getByLabel(/Monto a compensar/)).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await tarjeta.getByText("Ya lo reembolsé por fuera").click();
    await tarjeta.getByLabel("Referencia de la devolución").fill("REF-123");
    await tarjeta.getByLabel("Nota: cuándo y cómo se lo devolviste").fill("Se lo devolví por transferencia el lunes");
    await tarjeta.getByRole("button", { name: "Confirmar" }).click();
    await expect(tarjeta).toHaveCount(0);
  });

  test("la entrega en efectivo trae su formulario con la fecha topada en ahora", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 444);
    await aPorTransferir(jefa, compensacionId);
    await sql("update public.compensaciones set medio_devolucion = 'efectivo' where id = $1", [compensacionId]);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    await page.waitForLoadState("networkidle");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    const fecha = tarjeta.getByLabel("Fecha y hora en que le entregaste el efectivo");
    await expect(fecha).toHaveAttribute("max", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    await expect(tarjeta.getByRole("button", { name: "Marcar entregado en efectivo" })).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });
});

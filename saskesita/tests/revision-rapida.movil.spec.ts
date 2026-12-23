/**
 * E2E · revisión rápida en Safari de iPhone (spec panel-hoy §3 y §8): una ronda
 * por pantalla; aprobar y rechazar con un motivo frecuente; después de la
 * recarga dura, foco al h1 y role="status" «Aprobado SK-… · …»; el monto que no
 * cuadra se avisa; «Siguiente →» no arrastra el formulario abierto a la otra ronda; el chip
 * «El monto no coincide» marca «Falta dinero»; axe sin violaciones. Con ?pedido= cada prueba
 * ve solo su ronda.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { adjuntarArchivo, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { comprobantesDe, pagoDe, pedidoDe, pedir } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const MOTIVO_REFERENCIA = "No se alcanza a ver la referencia o la clave de rastreo de la transferencia.";

test.describe("E2E · Revisión rápida en el celular", () => {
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

  /**
   * El aviso tras la recarga dura. Con filtro por su texto: mientras React revela el streaming
   * (src/app/panel/loading.tsx) hay una copia oculta de la página con su propio `[data-aviso-recarga]`
   * vacío, y sin filtro el localizador ve dos (como en preventa-plazo-nuevo.dinero.spec.ts).
   */
  async function avisoTrasRecarga(page: Page, aviso: string) {
    await expect(page.locator("[data-aviso-recarga]").filter({ hasText: aviso })).toHaveText(aviso);
  }

  async function rondaNueva() {
    const v = await crearVariante({ precio: 410, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");
    return p;
  }

  test("aprobar anuncia lo hecho, deja el foco en el título y saca la ronda de la cola", async ({ page }) => {
    const p = await rondaNueva();
    await page.goto(`/panel/validacion-pagos/rapida?pedido=${p.id}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(`Comprobante 1 de 1 · ${p.numero}`);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);

    await page.getByRole("button", { name: "✓ Aprobar" }).click();
    await page.getByRole("button", { name: "Confirmar aprobación" }).click();

    await avisoTrasRecarga(page, `Aprobado ${p.numero} · no queda ninguno`);
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
  });

  test("rechazar con un motivo frecuente", async ({ page }) => {
    const p = await rondaNueva();
    await page.goto(`/panel/validacion-pagos/rapida?pedido=${p.id}`);
    await page.getByRole("button", { name: "✕ Rechazar" }).click();
    await page.getByRole("button", { name: "No se ve la referencia" }).click();
    await expect(page.getByLabel("Motivo (lo verá la clienta)")).toHaveValue(MOTIVO_REFERENCIA);
    await page.getByRole("button", { name: "Confirmar rechazo" }).click();

    await avisoTrasRecarga(page, `Rechazado ${p.numero} · no queda ninguno`);
    const [c] = await comprobantesDe(p.pagoId);
    expect(c).toMatchObject({ estado_revision: "rechazado", motivo_rechazo: MOTIVO_REFERENCIA });
  });

  test("si el monto recibido no cuadra, lo dice antes de aprobar", async ({ page }) => {
    const p = await rondaNueva();
    const esperado = Number((await pagoDe(p.pagoId)).monto);
    await page.goto(`/panel/validacion-pagos/rapida?pedido=${p.id}`);
    await page.getByRole("button", { name: "✓ Aprobar" }).click();
    await page.getByLabel(/¿El monto coincide\?/).uncheck();
    await page.getByLabel("Monto recibido").fill(String(esperado - 10));
    await expect(page.getByText("No cuadra: faltan $10.00.")).toBeVisible();
  });

  test("«Siguiente →» no arrastra lo capturado a la otra ronda", async ({ page }) => {
    await rondaNueva();
    await rondaNueva();
    // Sin ?pedido= se ve la cola completa: con las dos de esta prueba siempre hay «Siguiente →».
    await page.goto("/panel/validacion-pagos/rapida");
    await page.getByRole("button", { name: "✓ Aprobar" }).click();
    await page.getByLabel(/¿El monto coincide\?/).uncheck();
    await page.getByLabel("Monto recibido").fill("99999");
    const titulo = (await page.getByRole("heading", { level: 1 }).textContent()) ?? "";

    await page.getByRole("link", { name: "Siguiente →" }).click();
    await expect(page.getByRole("heading", { level: 1 })).not.toHaveText(titulo);
    // La otra ronda llega con el formulario cerrado y sin el monto de la anterior (no se aprueba nada).
    await expect(page.getByRole("button", { name: "✓ Aprobar" })).toBeVisible();
    await expect(page.getByLabel("Monto recibido")).toHaveCount(0);
  });

  test("«El monto no coincide» marca «Falta dinero» y lleva el foco a «Cuánto falta»", async ({ page }) => {
    const p = await rondaNueva();
    await page.goto(`/panel/validacion-pagos/rapida?pedido=${p.id}`);
    await page.getByRole("button", { name: "✕ Rechazar" }).click();
    await page.getByRole("button", { name: "El monto no coincide" }).click();
    await expect(page.getByLabel("Falta dinero (no gasta un intento)")).toBeChecked();
    await expect(page.getByLabel("Cuánto falta")).toBeFocused();
    // Sin decir cuánto falta no se rechaza: no se le gasta un intento a la clienta por descuido.
    await page.getByRole("button", { name: "Confirmar rechazo" }).click();
    await expect(page.getByText("Escribe cuánto falta.")).toBeVisible();
  });
});

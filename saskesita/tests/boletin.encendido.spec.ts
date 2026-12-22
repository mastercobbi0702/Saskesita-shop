/**
 * Boletín del pie con la tienda ENCENDIDA (B6 T3; E/P-07, S21): el formulario
 * lleva el aviso corto del documento legal con el nombre comercial del
 * proveedor; el alta queda en la base con su código de baja y la ve la
 * administradora en /panel/boletin. Las validaciones de hoy (correo sin TLD,
 * malformado o vacío) se trasladaron aquí desde boletin.publico.spec.ts.
 * Corre solo con PRUEBA_ENCENDIDO=1:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/boletin.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";

test.describe.configure({ mode: "serial" });

const AVISO =
  "Saskesita QA usa tu correo solo para enviarte su boletín; te das de baja cuando quieras con el enlace de cada boletín, como explica nuestro Aviso de privacidad.";
const CAMPO = "Tu correo para el boletín";

test.describe("E2E · boletín del pie con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await encenderTienda();
    // Cada alta cuenta contra el límite por IP (10/h): sin esto, repetir el archivo lo agota.
    await consultaPg("delete from public.rate_limits where split_part(clave, ':', 1) = 'boletin'");
  });
  test.afterAll(async () => {
    await consultaPg("delete from public.suscriptores where email like $1", [`${MARCA}-%`]);
    await apagarTienda();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    await page.goto("/");
  });

  test("el pie muestra el formulario con el aviso corto exacto, enlazado al aviso", async ({ page }) => {
    const pie = page.getByRole("contentinfo");
    await expect(pie.getByRole("heading", { name: "Boletín", exact: true })).toBeVisible();
    const form = pie.getByRole("form", { name: "Suscripción al boletín" });
    await expect(form.getByRole("textbox", { name: CAMPO })).toBeVisible();
    await expect(form.getByRole("button", { name: "Suscribirme" })).toBeEnabled();
    await expect(form.getByText(AVISO, { exact: true })).toBeVisible();
    await expect(form.getByRole("link", { name: "Aviso de privacidad" })).toHaveAttribute(
      "href",
      "/legal/aviso-privacidad",
    );

    const axe = await new AxeBuilder({ page })
      .include('form[aria-label="Suscripción al boletín"]')
      .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
  });

  test("un alta válida agradece, deja la fila con su código de baja y la ve la administradora", async ({
    page,
    browser,
  }) => {
    const correo = `${MARCA}-boletin-alta@saskesita.test`;
    const pie = page.getByRole("contentinfo");
    await pie.getByRole("textbox", { name: CAMPO }).fill(correo);
    await pie.getByRole("button", { name: "Suscribirme" }).click();
    await expect(pie.getByText("¡Gracias! Te avisaremos de novedades, preventas y ofertas.")).toBeVisible();
    await expect(pie.getByRole("textbox", { name: CAMPO })).toHaveCount(0);

    const filas = await consultaPg<{ activo: boolean; baja_token: string | null }>(
      "select activo, baja_token::text from public.suscriptores where email = $1",
      [correo],
    );
    expect(filas).toHaveLength(1);
    expect(filas[0].activo).toBe(true);
    expect(filas[0].baja_token).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);

    // El panel, en un contexto aparte con la sesión de la administradora (sin enrolar factores, R14).
    if (HAY_SESION_ADMIN) {
      const contexto = await browser.newContext({
        storageState: ESTADO_SESION,
        extraHTTPHeaders: { "x-real-ip": ipDePrueba() },
      });
      try {
        const panel = await contexto.newPage();
        await panel.goto("/panel/boletin");
        await expect(panel.getByRole("cell", { name: correo, exact: true })).toBeVisible();
      } finally {
        await contexto.close();
      }
    }
  });

  test("un correo sin TLD pasa la validación nativa pero el servidor lo rechaza", async ({ page }) => {
    const pie = page.getByRole("contentinfo");
    // `qa-boletin@invalido` es válido para `type="email"` (el navegador acepta
    // dominios sin punto), pero no para el servidor.
    await pie.getByRole("textbox", { name: CAMPO }).fill("qa-boletin@invalido");
    await pie.getByRole("button", { name: "Suscribirme" }).click();
    await expect(pie.getByRole("alert")).toHaveText("Escribe un correo válido.");
    await expect(pie.getByText(/¡Gracias!/)).toHaveCount(0);
  });

  test("un correo malformado no pasa la validación nativa del navegador", async ({ page }) => {
    const pie = page.getByRole("contentinfo");
    const campo = pie.getByRole("textbox", { name: CAMPO });
    await campo.fill("sin-arroba");
    await pie.getByRole("button", { name: "Suscribirme" }).click();
    const validez = await campo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      malformado: (el as HTMLInputElement).validity.typeMismatch,
    }));
    expect(validez).toEqual({ valido: false, malformado: true });
    await expect(pie.getByText(/¡Gracias!/)).toHaveCount(0);
  });

  test("enviar vacío queda bloqueado por el campo requerido", async ({ page }) => {
    const pie = page.getByRole("contentinfo");
    const campo = pie.getByRole("textbox", { name: CAMPO });
    await pie.getByRole("button", { name: "Suscribirme" }).click();
    const validez = await campo.evaluate((el) => ({
      valido: (el as HTMLInputElement).validity.valid,
      faltante: (el as HTMLInputElement).validity.valueMissing,
    }));
    expect(validez).toEqual({ valido: false, faltante: true });
    await expect(pie.getByText(/¡Gracias!/)).toHaveCount(0);
  });
});

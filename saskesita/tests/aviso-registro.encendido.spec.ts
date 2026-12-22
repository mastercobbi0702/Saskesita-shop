/**
 * Aviso corto del registro con la tienda ENCENDIDA (B6 T3, ajuste del maestro;
 * E/P-10): en /registro y /login va arriba de «Continuar con Google» (que también
 * crea la cuenta con los datos que da Google) y, en /registro, junto al
 * formulario. Nombra al responsable con el nombre comercial y la razón social de
 * la configuración `proveedor` (los de PROVEEDOR_PRUEBA). Corre solo con
 * PRUEBA_ENCENDIDO=1:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/aviso-registro.encendido.spec.ts
 * Cada página pasa axe con `wcag2a` y `wcag2aa` con el aviso puesto (B7 T0, 8).
 */
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";

test.describe.configure({ mode: "serial" });

const AVISO =
  "Saskesita QA, de Persona de Prueba QA, usa tu nombre y correo (o los que nos da Google si entras con Google) para crear y administrar tu cuenta, como explica nuestro Aviso de privacidad.";

test.describe("E2E · aviso corto del registro con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.beforeAll(async () => {
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
  });

  for (const ruta of ["/registro", "/login"]) {
    test(`${ruta}: el aviso exacto, enlazado al aviso, arriba de «Continuar con Google»`, async ({ page }) => {
      await page.goto(ruta);
      const aviso = page.getByText(AVISO, { exact: true });
      await expect(aviso).toBeVisible();
      await expect(aviso.getByRole("link", { name: "Aviso de privacidad" })).toHaveAttribute(
        "href",
        "/legal/aviso-privacidad",
      );
      const google = page.getByRole("button", { name: "Continuar con Google" });
      const [cajaAviso, cajaGoogle] = await Promise.all([aviso.boundingBox(), google.boundingBox()]);
      expect(cajaAviso!.y + cajaAviso!.height).toBeLessThanOrEqual(cajaGoogle!.y);
      // Una sola vez por página: el formulario de registro queda justo debajo.
      await expect(page.getByText(/usa tu nombre y correo/)).toHaveCount(1);
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations).toEqual([]);
    });
  }
});

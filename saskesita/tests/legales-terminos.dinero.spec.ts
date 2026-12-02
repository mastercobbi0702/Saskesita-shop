/**
 * E2E · Versiones de los Términos en /panel/legales (3j; A.3). NO publica: una
 * versión publicada no se puede borrar y cambiaría la vigente de toda la base
 * local. Prueba que el formulario no deja publicar un texto con marcadores del
 * borrador legal y que sí lo deja con el texto limpio. axe sin violaciones.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Versiones de los Términos", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test("con marcadores del borrador no deja publicar; con el texto limpio, sí", async ({ page }) => {
    await page.goto("/panel/legales");
    const region = page.getByRole("region", { name: "Versiones publicadas de los Términos" });
    await expect(region.getByLabel("Número de versión")).toHaveValue(/^\d+\.\d+$/);
    const texto = region.getByLabel("Texto de la versión a publicar");

    await texto.fill("## 1. Quién te vende\n[NOMBRE COMERCIAL], RFC [RFC].");
    await expect(region.getByRole("status")).toContainText("[NOMBRE COMERCIAL]");
    await expect(region.getByRole("button", { name: "Publicar versión" })).toBeDisabled();

    await texto.fill("## 1. Quién te vende\nSaskesita, RFC PELA800101AB1.");
    await expect(region.getByRole("button", { name: "Publicar versión" })).toBeEnabled();

    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });
});

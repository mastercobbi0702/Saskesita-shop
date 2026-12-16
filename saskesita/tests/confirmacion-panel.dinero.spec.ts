/**
 * E2E · confirmaciones con consecuencias (spec panel-hoy §4): diálogo propio con
 * role="dialog", aria-modal, foco adentro, Escape lo cierra y el foco regresa al
 * botón; nunca confirm() del navegador. «Cancelar por el proveedor» (fase 5)
 * pide escribir el nombre del producto. axe sin violaciones con el diálogo abierto.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { admin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Confirmaciones del panel", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("borrar una categoría pide confirmación en el diálogo del panel", async ({ page }) => {
    const nombre = `${MARCA} Categoría confirmación`;
    const slug = `${MARCA}-cat-confirmacion`;
    const { error } = await admin().from("categorias").insert({ nombre, slug });
    expect(error).toBeNull();
    let nativo = false;
    page.on("dialog", async (d) => {
      nativo = true;
      await d.dismiss();
    });
    try {
      await page.goto("/panel/categorias");
      const fila = page.getByRole("row").filter({ hasText: nombre });
      const borrar = fila.getByRole("button", { name: "Borrar" });
      await borrar.click();

      const dialogo = page.getByRole("dialog");
      await expect(dialogo).toBeVisible();
      await expect(dialogo).toHaveAttribute("aria-modal", "true");
      await expect(dialogo).toContainText(`¿Borrar la categoría "${nombre}"?`);
      await expect(dialogo.getByRole("button", { name: "No, volver" })).toBeFocused();
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(dialogo).toBeHidden();
      await expect(borrar).toBeFocused();
      await expect(fila).toBeVisible();

      await borrar.click();
      await dialogo.getByRole("button", { name: "Sí, continuar" }).click();
      await expect(fila).toBeHidden({ timeout: 15_000 });
      expect(nativo).toBe(false);
    } finally {
      await admin().from("categorias").delete().eq("slug", slug);
    }
  });

  test("«Cancelar por el proveedor» pide el nombre del producto una sola vez, en el diálogo", async ({ page }) => {
    const v = await crearVariante({ precio: 900, stock: 0, esPreventa: true });
    const { data } = await admin().from("productos").select("nombre").eq("id", v.productoId).single();
    const nombre = data!.nombre as string;

    await page.goto("/panel/preventas");
    // Si la lista de la fase 5 abre el detalle con otro control, usa ese (lo dice su plan).
    await page.getByRole("link", { name: nombre }).click();

    // La pantalla de la fase 5 traía su propio campo «Para confirmar, escribe el nombre»: ya no está.
    await expect(page.getByLabel(/Para confirmar, escribe el nombre/)).toHaveCount(0);
    // En la pantalla, el botón solo pide el motivo (5 caracteres o más); el nombre se escribe en el diálogo.
    const cancelar = page.getByRole("button", { name: "Cancelar la preventa a todas", exact: true });
    await expect(cancelar).toBeDisabled();
    await page.getByLabel("Motivo (queda en la bitácora)").fill("El proveedor canceló la producción");
    await expect(cancelar).toBeEnabled();
    await cancelar.click();

    const dialogo = page.getByRole("dialog");
    const campo = dialogo.getByLabel(`Escribe «${nombre}» para confirmar`);
    const confirmar = dialogo.getByRole("button", { name: "Cancelar preventa", exact: true });
    await expect(campo).toBeFocused();
    await expect(confirmar).toBeDisabled();
    await campo.fill("otro nombre");
    await expect(confirmar).toBeDisabled();
    await campo.fill(nombre);
    await expect(confirmar).toBeEnabled();
    // No se cancela de verdad: se vuelve.
    await dialogo.getByRole("button", { name: "No, volver", exact: true }).click();
    await expect(dialogo).toBeHidden();
    await expect(cancelar).toBeFocused();
  });
});

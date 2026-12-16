import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";

/**
 * Pruebas E2E de Inventario del panel (`/panel/inventario`) con sesión de
 * administradora. Corren en el proyecto `admin` (reutiliza la sesión de
 * `auth.setup.ts`).
 *
 * REGLA DE ORO: NO MUTAR la base de datos. NO se guarda ningún ajuste de stock.
 * Se verifica la estructura de la lista, la presencia de los controles de ajuste
 * rápido y el resaltado de stock bajo. El stepper +/− y el selector de motivo
 * son estado LOCAL del componente; manipularlos no toca la BD mientras no se
 * pulse "Guardar" (cosa que estas pruebas NO hacen).
 */

const UMBRAL_BAJO = 3;

// Solo los renglones del inventario: el banner de alertas del panel también
// pinta <li> dentro de <main> y saldría primero.
const renglones = (page: Page) =>
  page
    .getByRole("main")
    .getByRole("listitem")
    .filter({ has: page.getByText("Stock", { exact: true }) });

test.describe("Panel · Inventario (/panel/inventario)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/inventario");
  });

  test("muestra el encabezado de Inventario", async ({ page }) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Inventario" }),
    ).toBeVisible();
    await expect(page.getByText(/cada cambio queda registrado/)).toBeVisible();
  });

  test("lista al menos una variante con su producto y stock", async ({
    page,
  }) => {
    const items = renglones(page);
    const total = await items.count();
    expect(total).toBeGreaterThanOrEqual(1);

    // La primera variante muestra la etiqueta "Stock".
    await expect(
      items.first().getByText("Stock", { exact: true }),
    ).toBeVisible();
  });

  test("cada variante tiene los controles de ajuste rápido (+/−, motivo, guardar)", async ({
    page,
  }) => {
    const primera = renglones(page).first();

    // Stepper +/−.
    await expect(
      primera.getByRole("button", { name: "Sumar uno" }),
    ).toBeVisible();
    await expect(
      primera.getByRole("button", { name: "Restar uno" }),
    ).toBeVisible();

    // Selector de motivo con sus opciones.
    const motivo = primera.getByRole("combobox");
    await expect(motivo).toBeVisible();
    for (const op of ["Ajuste", "Reabasto", "Merma"]) {
      await expect(motivo.locator("option", { hasText: op })).toHaveCount(1);
    }

    // Botón Guardar presente y deshabilitado mientras no haya cambio (delta = 0).
    const guardar = primera.getByRole("button", { name: "Guardar" });
    await expect(guardar).toBeVisible();
    await expect(guardar).toBeDisabled();
  });

  test("el stepper actualiza la vista previa y habilita Guardar (sin guardar)", async ({
    page,
  }) => {
    const primera = renglones(page).first();
    const guardar = primera.getByRole("button", { name: "Guardar" });

    // Al sumar uno, el botón Guardar se habilita (cambio pendiente, estado local).
    await primera.getByRole("button", { name: "Sumar uno" }).click();
    await expect(guardar).toBeEnabled();
    // Indicador del delta acumulado.
    await expect(primera.getByText("(+1)")).toBeVisible();

    // Revertir el delta deja Guardar deshabilitado de nuevo: nada que persistir.
    await primera.getByRole("button", { name: "Restar uno" }).click();
    await expect(guardar).toBeDisabled();
    // IMPORTANTE: no se pulsa "Guardar"; la BD queda intacta.
  });

  test("resalta las variantes con stock bajo (≤ umbral) si las hay", async ({
    page,
  }) => {
    const aviso = page.getByText(/variante\(s\) con stock bajo/);

    if (await aviso.isVisible().catch(() => false)) {
      // El aviso es GLOBAL (todo el inventario) y menciona el umbral. Las
      // insignias "Bajo" se pintan por fila, así que con la paginación pueden
      // estar en otra página: no exigimos que haya una en la página actual.
      await expect(aviso).toContainText(String(UMBRAL_BAJO));
    } else {
      // Sin aviso → no hay stock bajo en ningún lado → 0 insignias en esta página.
      expect(await page.getByText("Bajo", { exact: true }).count()).toBe(0);
    }
  });

  test("Guardar pide confirmación en el diálogo del panel; «No, volver» no guarda nada", async ({ page }) => {
    const primera = renglones(page).first();
    await primera.getByRole("button", { name: "Sumar uno" }).click();
    const guardar = primera.getByRole("button", { name: "Guardar" });
    await guardar.click();

    const dialogo = page.getByRole("dialog");
    await expect(dialogo).toBeVisible();
    await expect(dialogo).toContainText("El inventario de esta variante pasa de");
    await expect(dialogo.getByRole("button", { name: "No, volver" })).toBeFocused();
    await dialogo.getByRole("button", { name: "No, volver" }).click();

    await expect(dialogo).toBeHidden();
    await expect(guardar).toBeFocused();
    // Nada se guardó: el cambio sigue pendiente y no hay «✓ Guardado».
    await expect(primera.getByText("(+1)")).toBeVisible();
    await expect(primera.getByText("✓ Guardado")).toHaveCount(0);
  });
});

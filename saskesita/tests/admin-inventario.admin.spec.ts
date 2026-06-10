import { test, expect } from "@playwright/test";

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

test.describe("Panel · Inventario (/panel/inventario)", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/panel/inventario");
  });

  test("muestra el encabezado de Inventario", async ({ page }) => {
    await expect(
      page.getByRole("heading", { level: 1, name: "Inventario" }),
    ).toBeVisible();
    await expect(
      page.getByText(/cada cambio queda registrado/),
    ).toBeVisible();
  });

  test("lista al menos una variante con su producto y stock", async ({
    page,
  }) => {
    const items = page.getByRole("listitem");
    const total = await items.count();
    expect(total).toBeGreaterThanOrEqual(1);

    // La primera variante muestra la etiqueta "Stock".
    await expect(items.first().getByText("Stock", { exact: true })).toBeVisible();
  });

  test("cada variante tiene los controles de ajuste rápido (+/−, motivo, guardar)", async ({
    page,
  }) => {
    const primera = page.getByRole("listitem").first();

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
      await expect(
        motivo.locator("option", { hasText: op }),
      ).toHaveCount(1);
    }

    // Botón Guardar presente y deshabilitado mientras no haya cambio (delta = 0).
    const guardar = primera.getByRole("button", { name: "Guardar" });
    await expect(guardar).toBeVisible();
    await expect(guardar).toBeDisabled();
  });

  test("el stepper actualiza la vista previa y habilita Guardar (sin guardar)", async ({
    page,
  }) => {
    const primera = page.getByRole("listitem").first();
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
      // Si hay aviso de stock bajo, debe existir al menos una insignia "Bajo".
      const insignias = page.getByText("Bajo", { exact: true });
      expect(await insignias.count()).toBeGreaterThanOrEqual(1);
      // El aviso menciona el umbral configurado.
      await expect(aviso).toContainText(String(UMBRAL_BAJO));
    } else {
      // Sin aviso, no debería haber insignias "Bajo": estado consistente.
      expect(
        await page.getByText("Bajo", { exact: true }).count(),
      ).toBe(0);
    }
  });
});

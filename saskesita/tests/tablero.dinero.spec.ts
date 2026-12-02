/**
 * E2E · Tablero del panel (3j, spec §8.3): un reembolso con el plazo vencido sale
 * en rojo en «Por transferir» y enlaza al pedido; la tarjeta de arriba cuenta
 * los comprobantes por revisar. axe sin violaciones.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { sql } from "./helpers/pedido-y-pago";
import { aPorTransferir, compensacionEsperando } from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Tablero", () => {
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

  test("un reembolso vencido sale en rojo en «Por transferir» y enlaza al pedido", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 515);
    await aPorTransferir(jefa, compensacionId);
    await sql(
      `update public.compensaciones
          set elegido_en = now() - interval '10 days', transferir_antes_de = now() - interval '1 day'
        where id = $1`,
      [compensacionId],
    );

    await page.goto("/panel");
    const tarea = page.getByRole("region", { name: "Por transferir (pagos de más y reembolsos)" });
    const fila = tarea.getByRole("listitem").filter({ hasText: `Pedido #${p.numero}` });
    await expect(fila).toHaveAttribute("data-semaforo", "rojo");
    // El semáforo no se entiende solo por el color del punto: «(urgente)» se ve (no es sr-only de 1 px).
    expect((await fila.getByText("(urgente)").boundingBox())?.width ?? 0).toBeGreaterThan(1);
    await expect(fila.getByRole("link", { name: `Pedido #${p.numero}` })).toHaveAttribute(
      "href",
      `/panel/pedidos/${p.id}`,
    );
    // La tarjeta va primero; el «Ver todo» del tablero repite el título (modo estricto).
    await expect(page.getByRole("main").locator("a", { hasText: "Comprobantes por revisar" }).first()).toHaveAttribute(
      "href",
      "/panel/validacion-pagos",
    );
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });
});

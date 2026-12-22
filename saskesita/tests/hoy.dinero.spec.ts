/**
 * E2E · «Hoy» (spec panel-hoy §1): reemplaza al Dashboard; las tareas sembradas
 * salen en orden fijo con su caso más viejo y su botón; axe sin violaciones. El
 * estado vacío se prueba en unit (hoy-tareas.test.ts): la base local es
 * compartida y siempre trae pendientes de otras suites.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { adjuntarArchivo, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { pedir, sql } from "./helpers/pedido-y-pago";
import { aPorTransferir, compensacionEsperando } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Hoy", () => {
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

  test("las tareas salen en orden, con su caso más viejo y su botón", async ({ page }) => {
    // Un producto activo sin foto ni país: cae en «Catálogo». Con la tienda encendida (B7 T2) la
    // 0046 no deja un activo sin país (A/H13): solo le falta la foto.
    const v = await crearVariante({ precio: 330, stock: 3, ...(TIENDA_ENCENDIDA ? {} : { paisOrigen: null }) });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto("/panel");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1, name: "Hoy" })).toBeVisible();

    const comprobantes = main.locator('[data-tarjeta="comprobantes"]');
    await expect(comprobantes.getByRole("heading", { level: 2, name: /^Comprobantes por revisar/ })).toBeVisible();
    // El más viejo puede ser un pedido sembrado por sembrar-qa (#1002) y no el de esta prueba (SK-…).
    await expect(comprobantes).toContainText(/el más viejo: (SK-|#)\d+, hace/);
    await expect(comprobantes.getByRole("link", { name: "Revisar: Comprobantes por revisar" })).toHaveAttribute(
      "href",
      "/panel/validacion-pagos/rapida",
    );

    const catalogo = main.locator('[data-tarjeta="catalogo"]');
    await expect(catalogo).toContainText("sin foto");
    if (!TIENDA_ENCENDIDA) await expect(catalogo).toContainText("sin país de origen");

    const orden = await main
      .locator("[data-tarjeta]")
      .evaluateAll((els) => els.map((e) => e.getAttribute("data-tarjeta")));
    expect(orden.indexOf("comprobantes")).toBeGreaterThanOrEqual(0);
    expect(orden.indexOf("comprobantes")).toBeLessThan(orden.indexOf("catalogo"));

    // Las métricas ya no viven aquí (se fueron a Reportes).
    await expect(main.getByText("Pedidos por estado")).toHaveCount(0);

    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  // Lo que cubría tablero.dinero.spec.ts de 3j (se borra en el Step 4): el semáforo rojo del dinero vencido.
  test("un reembolso con el plazo vencido pinta su tarjeta en rojo y su botón lleva a «Por transferir»", async ({ page }) => {
    const { compensacionId } = await compensacionEsperando(jefa, 515);
    await aPorTransferir(jefa, compensacionId);
    await sql(
      `update public.compensaciones
          set elegido_en = now() - interval '10 days', disponible_desde = now() - interval '9 days',
              transferir_antes_de = now() - interval '1 day'
        where id = $1`,
      [compensacionId],
    );

    await page.goto("/panel");
    const dinero = page.getByRole("main").locator('[data-tarjeta="dinero"]');
    await expect(dinero).toHaveAttribute("data-semaforo", "rojo");
    // El semáforo no se entiende solo por el color del borde: «(urgente)» se ve (no es sr-only de 1 px).
    expect((await dinero.getByText("(urgente)").boundingBox())?.width ?? 0).toBeGreaterThan(1);
    await expect(dinero.getByRole("link", { name: "Transferir: Reembolsos por transferir" })).toHaveAttribute(
      "href",
      "/panel/reembolsos?pestana=por-transferir",
    );
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });
});

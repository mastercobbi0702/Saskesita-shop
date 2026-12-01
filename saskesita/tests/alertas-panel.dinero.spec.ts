/**
 * E2E · alertas del panel (3i, spec §8 «Alertas»): el contador «Por revisar» en
 * el menú y en el título, y el banner rojo de alertas_panel (aquí, un aviso
 * pendiente de hace 40 minutos). El aviso sembrado se borra al terminar.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { adjuntarArchivo, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { pedir, sql } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · alertas y contador del panel", () => {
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

  test("con una ronda por revisar, «Comprobantes» y el título llevan el contador", async ({ page }) => {
    const v = await crearVariante({ precio: 330, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto("/panel");
    await expect(
      page.getByRole("complementary").getByRole("link", { name: /^Comprobantes, \d+ por revisar$/ }),
    ).toBeVisible();
    await expect(page).toHaveTitle(/^\(\d+\) Panel · Saskesita$/);
  });

  test("un correo pendiente de hace 40 minutos enciende el banner rojo", async ({ page }) => {
    const [{ id }] = await sql<{ id: number }>(
      `insert into public.avisos (pedido_id, tipo, para, datos, clave_idem, caduca_en, enviar_desde, creado_en)
       values (null, 'prueba', 'tienda', '{}', $1, now() + interval '1 hour',
               now() - interval '40 minutes', now() - interval '40 minutes')
       returning id`,
      [`${MARCA}-alerta-atrasada`],
    );
    try {
      await page.goto("/panel");
      const banner = page.getByRole("alert", { name: "Alertas del panel" });
      await expect(banner.locator('[data-clave="avisos_atrasados"]')).toBeVisible();
      await expect(banner).toContainText("Hay correos sin enviar desde hace más de 30 minutos.");
    } finally {
      await sql("delete from public.avisos where id = $1", [id]);
    }
  });
});

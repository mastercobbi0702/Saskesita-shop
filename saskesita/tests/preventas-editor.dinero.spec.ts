/**
 * Fase 5 · editor de productos (spec preventas §6): cierre en hora del Centro, cupo
 * y límite por persona se guardan; el aviso del cierre posterior a la llegada no
 * bloquea; una preventa en borrador también necesita fecha (§1).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { sql } from "./helpers/pedido-y-pago";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const enDias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const AVISO = "Ojo: el cierre queda después de la fecha estimada de llegada.";

test.describe("E2E · editor con cierre, cupo y límite (fase 5)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  async function llenarPreventa(page: import("@playwright/test").Page, slug: string, estado: "activo" | "borrador") {
    await page.goto("/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(`${MARCA} ${slug}`);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("900");
    await page.getByLabel("Estado", { exact: true }).selectOption(estado);
    await page.getByLabel("País de origen").fill("Japón");
    await page.getByRole("checkbox", { name: /^Es preventa/ }).check();
    await page.getByLabel("% de anticipo").fill("40");
  }

  test("guarda cierre, cupo y límite; el aviso del cierre tardío no bloquea", async ({ page }) => {
    const slug = `${MARCA}-e2e-cupo`;
    await llenarPreventa(page, slug, "activo");
    // Fase 6 (spec panel-hoy §6): publicar pide foto.
    await subirFotoDePrueba(page);
    await page.getByLabel("Fecha estimada de llegada").fill(enDias(30));
    const cierre = page.getByLabel("Cierre de la preventa (hora del Centro)");
    await cierre.fill(`${enDias(40)}T18:00`);
    await expect(page.getByText(AVISO)).toBeVisible();
    await cierre.fill(`${enDias(20)}T18:00`);
    await expect(page.getByText(AVISO)).toHaveCount(0);
    await page.getByLabel("Cupo (piezas)").fill("12");
    await page.getByLabel("Límite por persona").fill("2");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos");

    const [fila] = await sql<{ cierre: string; cupo: number; limite: number }>(
      `select to_char(preventa_cierre_en at time zone 'America/Mexico_City', 'YYYY-MM-DD"T"HH24:MI') as cierre,
              preventa_cupo as cupo, preventa_limite_por_persona as limite
         from public.productos where slug = $1`,
      [slug],
    );
    expect(fila).toEqual({ cierre: `${enDias(20)}T18:00`, cupo: 12, limite: 2 });
  });

  test("una preventa en borrador sin fecha no se guarda", async ({ page }) => {
    const slug = `${MARCA}-e2e-borrador`;
    await llenarPreventa(page, slug, "borrador");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(page.getByText("Una preventa necesita su fecha estimada de llegada, aunque esté en borrador.")).toBeVisible();
    expect(await sql("select id from public.productos where slug = $1", [slug])).toHaveLength(0);
  });

  // Fix ronda 2 de la Tarea 7: `cierreDesdeCampo` da null con un campo ilegible (año de 5 dígitos,
  // segundos, texto libre) y null también significa «sin cierre»; sin la regla del Step 5.6 se
  // guardaría una preventa sin tope de tiempo sin avisar. Chromium deja teclear el año de 5 dígitos.
  test("un cierre ilegible no se guarda como «sin cierre»", async ({ page }) => {
    const slug = `${MARCA}-e2e-cierre-ilegible`;
    await llenarPreventa(page, slug, "activo");
    await page.getByLabel("Fecha estimada de llegada").fill(enDias(30));
    await page.getByLabel("Cierre de la preventa (hora del Centro)").fill("20261-12-15T17:30");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(page.getByText("La fecha y hora de cierre no son válidas.")).toBeVisible();
    expect(await sql("select id from public.productos where slug = $1", [slug])).toHaveLength(0);
  });
});

/**
 * E2E · Productos de la fase 3 (3j, spec §8.6; A.5): preventa con anticipo por
 * monto, país y empaque; fecha pasada rechazada; no pasa a contado con una
 * preventa abierta; aviso de preventas activas sin fecha futura.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { pedir, sql } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { borrarFotosDeMarca, subirFotoDePrueba } from "./helpers/editor-producto";

test.use({ storageState: ESTADO_SESION });

const enDias = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test.describe("E2E · Productos de la fase 3", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await borrarFotosDeMarca(MARCA);
    await limpiarTodo();
  });

  async function llenarPreventa(page: import("@playwright/test").Page, slug: string, fecha: string) {
    await page.goto("/panel/productos/nuevo");
    await page.getByLabel("Nombre del producto").fill(`${MARCA} ${slug}`);
    await page.getByLabel("Slug (URL)").fill(slug);
    await page.getByLabel("Precio base").fill("900");
    await page.getByLabel("Estado", { exact: true }).selectOption("activo");
    await page.getByLabel("País de origen").fill("Japón");
    // Fase 6 (spec panel-hoy §6): publicar pide foto.
    await subirFotoDePrueba(page);
    await page.getByRole("checkbox", { name: /^Es preventa/ }).check();
    await page.getByLabel("Fecha estimada de llegada").fill(fecha);
  }

  test("preventa con anticipo de monto fijo, país de origen y detalles del empaque", async ({ page }) => {
    const slug = `${MARCA}-e2e-monto`;
    await llenarPreventa(page, slug, enDias(60));
    await page.getByLabel("Monto fijo por pieza").check();
    await page.getByLabel("Anticipo mínimo por pieza ($)").fill("200");
    await page.getByLabel("Detalles del empaque").fill("Caja con esquina golpeada");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await page.waitForURL("**/panel/productos");

    const [fila] = await sql<{
      anticipo_pct: number | null;
      monto: string;
      pais_origen: string;
      fecha: string;
      detalles_empaque: string;
    }>(
      `select p.anticipo_pct, p.anticipo_minimo_monto::text as monto, p.pais_origen,
              p.fecha_estimada_llegada::text as fecha, v.detalles_empaque
         from public.productos p join public.variantes v on v.producto_id = p.id
        where p.slug = $1`,
      [slug],
    );
    expect(fila).toEqual({
      anticipo_pct: null,
      monto: "200.00",
      pais_origen: "Japón",
      fecha: enDias(60),
      detalles_empaque: "Caja con esquina golpeada",
    });
  });

  test("una preventa activa con fecha pasada no se guarda", async ({ page }) => {
    const slug = `${MARCA}-e2e-pasada`;
    await llenarPreventa(page, slug, enDias(-1));
    await page.getByLabel("% de anticipo").fill("40");
    await page.getByRole("button", { name: "Crear producto" }).click();
    await expect(page.getByText("Una preventa activa necesita una fecha estimada de llegada futura.")).toBeVisible();
    const filas = await sql("select id from public.productos where slug = $1", [slug]);
    expect(filas).toHaveLength(0);
  });

  test("no pasa a contado con una preventa abierta", async ({ page }) => {
    const v = await crearVariante({ precio: 700, stock: 5, esPreventa: true, anticipoPct: 30, fechaEstimada: enDias(90) });
    await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: `${MARCA}-e2e-contado@saskesita.test`, cp: "39300" });
    await page.goto(`/panel/productos/${v.productoId}/editar`);
    await page.getByRole("checkbox", { name: /^Es preventa/ }).uncheck();
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText(/no puede pasar a contado/)).toBeVisible();
    const [p] = await sql<{ es_preventa: boolean }>("select es_preventa from public.productos where id = $1", [v.productoId]);
    expect(p.es_preventa).toBe(true);
  });

  test("al editar se precargan monto, país y empaque, y guardar sin cambios no los pierde", async ({ page }) => {
    const v = await crearVariante({ precio: 800, stock: 3, esPreventa: true, anticipoPct: 30, fechaEstimada: enDias(45) });
    await sql("update public.productos set anticipo_pct = null, anticipo_minimo_monto = 150, pais_origen = 'China' where id = $1", [v.productoId]);
    await sql("update public.variantes set detalles_empaque = 'Caja sellada' where id = $1", [v.varianteId]);
    await page.goto(`/panel/productos/${v.productoId}/editar`);
    await expect(page.getByLabel("Monto fijo por pieza")).toBeChecked();
    await expect(page.getByLabel("Anticipo mínimo por pieza ($)")).toHaveValue("150");
    await expect(page.getByLabel("País de origen")).toHaveValue("China");
    await expect(page.getByLabel("Detalles del empaque")).toHaveValue("Caja sellada");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await page.waitForURL("**/panel/productos");
    const [fila] = await sql<{ pct: number | null; monto: string; pais: string; empaque: string }>(
      `select p.anticipo_pct as pct, p.anticipo_minimo_monto::text as monto, p.pais_origen as pais, v.detalles_empaque as empaque
         from public.productos p join public.variantes v on v.producto_id = p.id where p.id = $1`,
      [v.productoId],
    );
    expect(fila).toEqual({ pct: null, monto: "150.00", pais: "China", empaque: "Caja sellada" });
  });

  test("el listado avisa de las preventas activas con la fecha vencida", async ({ page }) => {
    const v = await crearVariante({ precio: 650, stock: 2, esPreventa: true, anticipoPct: 50, fechaEstimada: enDias(-3) });
    const [{ nombre }] = await sql<{ nombre: string }>("select nombre from public.productos where id = $1", [v.productoId]);
    await page.goto("/panel/productos");
    const aviso = page.getByRole("alert", { name: "Preventas sin fecha futura" });
    await expect(aviso).toContainText(nombre);
    await expect(aviso.getByRole("link", { name: nombre })).toHaveAttribute("href", `/panel/productos/${v.productoId}/editar`);
    // Solo el aviso: las insignias de estado del listado son anteriores a 3j.
    const axe = await new AxeBuilder({ page }).include('[aria-label="Preventas sin fecha futura"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
  });
});

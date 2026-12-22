/**
 * Fase 5 · panel «Preventas» (spec preventas §6 y §9 «panel: registrar llegada con
 * vista previa»): la vista previa dice a quién le toca sin cambiar nada y la llegada
 * reparte en orden de compra. Proyecto `admin` (sesión de la administradora).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { conComprobante, consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { apartar, crearPreventaProducto, disponible, enFila, renglonDe } from "./helpers/fila";
import { esperarRecarga } from "./helpers/recarga-panel";

test.describe.configure({ mode: "serial" });

test.describe("E2E · panel «Preventas» (fase 5)", () => {
  test.skip(!credencialesPresentes(), "Necesita Supabase local.");
  let jefa: UsuarioPrueba;

  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("registrar llegada: vista previa sin cambios y reparto en orden de compra", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto({ cupo: 5 });
    const a = await enFila(jefa, p.varianteId, 1);
    const b = await enFila(jefa, p.varianteId, 1);
    const [{ nombre }] = await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [
      p.productoId,
    ]);

    await page.goto("/panel/preventas");
    await page.getByRole("main").getByRole("link", { name: nombre, exact: true }).click();
    await page.waitForURL(`**/panel/preventas/${p.productoId}`);

    const fila = page.getByRole("table", { name: "Fila de pedidos" });
    await expect(fila.getByRole("row").nth(1)).toContainText(a.numero);
    await expect(fila.getByRole("row").nth(2)).toContainText(b.numero);

    await page.getByLabel("Piezas que llegaron").fill("1");
    await page.getByRole("button", { name: "Ver reparto" }).click();
    const previa = page.getByRole("region", { name: "Vista previa del reparto" });
    // WCAG 4.1.3: aparece tras la acción, así que va dentro de una región viva que el lector de pantalla anuncia.
    await expect(page.locator('[aria-live="polite"]').filter({ has: previa })).toHaveCount(1);
    await expect(previa).toContainText(a.numero);
    await expect(previa).not.toContainText(b.numero);
    // La vista previa no deja nada.
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    expect(await disponible(p.varianteId)).toBe(0);

    await previa.getByRole("button", { name: "Confirmar llegada" }).click();
    // La acción termina con la recarga dura del panel (bug de Next #86055): lo de abajo mira la recargada.
    await esperarRecarga(page, () => page.locator("dialog[data-confirmacion][open] [data-confirmar]").click());
    await expect.poll(async () => (await renglonDe(a.id, p.varianteId)).llegada, { timeout: 15_000 }).toBe(true);
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    // «En fila» de B ya estaba antes de la llegada: sin la recarga, eso pasaba sobre la página vieja. La
    // recargada ya no trae la vista previa y A tiene su pieza.
    await expect(previa).toHaveCount(0);
    await expect(fila.getByRole("row").filter({ hasText: a.numero })).toContainText("1 / 1");
    await expect(fila.getByRole("row").filter({ hasText: b.numero })).toContainText("En fila");
  });

  test("cancelar por el proveedor con un comprobante en revisión: muestra «Revísalos primero» en vez de recargar", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto();
    await enFila(jefa, p.varianteId, 1); // anticipo verificado: se cancela y recibe su opción
    const enRevision = await apartar(p.varianteId, 1);
    await conComprobante(enRevision.pagoId); // comprobante en revisión: no se toca (spec §5)
    const [{ nombre }] = await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [
      p.productoId,
    ]);

    await page.goto(`/panel/preventas/${p.productoId}`);
    await page.getByLabel("Motivo (queda en la bitácora)").fill("El fabricante canceló la producción");
    await page.getByRole("button", { name: "Cancelar la preventa a todas" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await dialogo.getByLabel(`Escribe «${nombre}» para confirmar`).fill(nombre);
    await dialogo.locator("[data-confirmar]").click();

    const informe = page.getByRole("region", { name: "Resultado de la cancelación" });
    await expect(informe).toContainText("Revísalos primero");
    await expect(informe).toContainText(enRevision.numero);
    await expect(page.locator('[aria-live="polite"]').filter({ has: informe })).toHaveCount(1);
  });

  test("con una red caída, «Ver reparto» y «Cancelar a todas» avisan en la pantalla (no van al error.tsx)", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto();
    await enFila(jefa, p.varianteId, 1);
    const [{ nombre }] = await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [
      p.productoId,
    ]);
    await page.goto(`/panel/preventas/${p.productoId}`);
    // Solo las Server Actions (POST a la página) se caen: la lectura de la pantalla ya cargó.
    await page.route(`**/panel/preventas/${p.productoId}`, (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
    const aviso = page.getByRole("alert").filter({ hasText: /\S/ });

    await page.getByLabel("Piezas que llegaron").fill("1");
    await page.getByRole("button", { name: "Ver reparto" }).click();
    await expect(aviso).toBeVisible();
    await expect(page.getByRole("heading", { name: nombre })).toBeVisible();

    await page.getByLabel("Motivo (queda en la bitácora)").fill("El fabricante canceló la producción");
    await page.getByRole("button", { name: "Cancelar la preventa a todas" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await dialogo.getByLabel(`Escribe «${nombre}» para confirmar`).fill(nombre);
    await dialogo.locator("[data-confirmar]").click();
    await expect(aviso.nth(1)).toBeVisible();
    await expect(page.getByRole("heading", { name: nombre })).toBeVisible();
  });

  test("«Cerrar ahora» sigue disponible con una llegada repartida y sin cierre (estado «Llegando»)", async ({ page }) => {
    test.setTimeout(90_000);
    const p = await crearPreventaProducto();
    await enFila(jefa, p.varianteId, 1);
    await enFila(jefa, p.varianteId, 1);
    const llegada = await jefa.sb.rpc("registrar_llegada_producto", {
      p_variante_id: p.varianteId,
      p_piezas_llegaron: 1,
      p_nota: undefined,
    });
    expect(llegada.error).toBeNull();

    await page.goto(`/panel/preventas/${p.productoId}`);
    await expect(page.getByText("Llegando · llega en")).toBeVisible();
    await page.getByRole("button", { name: "Cerrar ahora" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect
      .poll(
        async () =>
          (await consultaPg<{ c: boolean }>("select preventa_cierre_en is not null as c from public.productos where id = $1", [p.productoId]))[0].c,
        { timeout: 15_000 },
      )
      .toBe(true);
  });
});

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
    await expect(previa).toContainText(a.numero);
    await expect(previa).not.toContainText(b.numero);
    // La vista previa no deja nada.
    expect(await renglonDe(a.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
    expect(await disponible(p.varianteId)).toBe(0);

    await previa.getByRole("button", { name: "Confirmar llegada" }).click();
    await expect.poll(async () => (await renglonDe(a.id, p.varianteId)).llegada, { timeout: 15_000 }).toBe(true);
    expect(await renglonDe(b.id, p.varianteId)).toMatchObject({ llegada: false, piezas_apartadas: 0 });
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
    await page.getByLabel(`Para confirmar, escribe el nombre del producto: ${nombre}`).fill(nombre);
    await page.getByRole("button", { name: "Cancelar la preventa a todas" }).click();

    const informe = page.getByRole("region", { name: "Resultado de la cancelación" });
    await expect(informe).toContainText("Revísalos primero");
    await expect(informe).toContainText(enRevision.numero);
  });
});

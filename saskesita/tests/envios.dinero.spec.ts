/**
 * E2E · Envíos con la matriz de la 0036 (3i, spec §8.5): «→ Enviado» exige
 * guía, en reparto el formulario solo corrige la guía, los filtros «Esperando
 * pago» y «Contra entrega por cobrar», y T14/T21 (lo de existencia ya salió).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { pedidoDe, pedir, sql } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Envíos (matriz nueva)", () => {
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

  test("en pagado no hay «→ Enviado» suelto: la guía lo marca enviado", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 720, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);

    await page.goto(`/panel/pedidos/${p.id}`);
    const acciones = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Acciones", exact: true }),
    });
    await expect(acciones.getByRole("button", { name: "→ En preparación" })).toBeVisible();
    await expect(acciones.getByRole("button", { name: "→ Enviado" })).toHaveCount(0);

    await expect(async () => {
      if ((await pedidoDe(p.id)).estado !== "enviado") {
        await acciones.getByRole("button", { name: /Estafeta/ }).click({ timeout: 2_000 });
        await acciones.getByPlaceholder(/Número de guía/).fill(`${MARCA}-G1`);
        await acciones.getByRole("button", { name: /Marcar como enviado/ }).click({ timeout: 2_000 });
      }
      expect((await pedidoDe(p.id)).estado).toBe("enviado");
    }).toPass({ timeout: 30_000 });
    expect((await pedidoDe(p.id)).guia_tracking).toBe(`${MARCA}-G1`);
  });

  test("en reparto el formulario solo corrige la guía; el estado no cambia", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 730, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);
    await sql(
      "update public.pedidos set estado = 'en_reparto', paqueteria = 'fedex', guia_tracking = 'G-VIEJA' where id = $1",
      [p.id],
    );

    await page.goto(`/panel/pedidos/${p.id}`);
    const acciones = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Acciones", exact: true }),
    });
    await expect(acciones.getByText("Solo se actualiza la guía; el estado no cambia.")).toBeVisible();
    await expect(async () => {
      if ((await pedidoDe(p.id)).guia_tracking !== `${MARCA}-G2`) {
        await acciones.getByPlaceholder(/Número de guía/).fill(`${MARCA}-G2`);
        await acciones.getByRole("button", { name: "Actualizar guía" }).click({ timeout: 2_000 });
      }
      expect((await pedidoDe(p.id)).guia_tracking).toBe(`${MARCA}-G2`);
    }).toPass({ timeout: 30_000 });
    expect((await pedidoDe(p.id)).estado).toBe("en_reparto");
  });

  test("T14 y T21: avisa de la guía de lo de existencia y no ofrece avances de más", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 750, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);
    const guiaExistencia = `${MARCA}-GE`;
    const acciones = page.locator("section").filter({
      has: page.getByRole("heading", { name: "Acciones", exact: true }),
    });

    // T14: el pedido llegó a enviado sin pasar por el panel, con la guía de lo de existencia.
    await sql(
      "update public.pedidos set estado = 'enviado', guia_tracking = $2, guia_existencia = $2, existencia_enviada_en = now() where id = $1",
      [p.id, guiaExistencia],
    );
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(acciones.getByText(/Esta guía es la de lo de existencia/)).toBeVisible();
    await expect(acciones.getByRole("button", { name: "→ En reparto" })).toBeVisible();

    // T21: la reversa lo regresó a pagado con la guía de lo de existencia ya salida.
    await sql("update public.pedidos set estado = 'pagado', guia_tracking = null, entregado_en = null where id = $1", [p.id]);
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(acciones.getByText(`Lo de existencia ya salió con la guía ${guiaExistencia}`)).toBeVisible();
    await expect(acciones.getByRole("button", { name: "→ Enviado" })).toHaveCount(0);

    // Y de vuelta a la cola de preventa: Envíos no le ofrece nada.
    await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(acciones.getByText("No hay avances de estado disponibles ahora mismo.")).toBeVisible();
    await expect(acciones.getByText("Paquetería y guía")).toHaveCount(0);
  });

  test("los filtros «Esperando pago» y «Contra entrega por cobrar»", async ({ page }) => {
    const v = await crearVariante({ precio: 540, stock: 4 });
    const esperando = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const ce = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });

    await page.goto("/panel/envios");
    await page.getByRole("link", { name: "Esperando pago", exact: true }).click();
    await expect(page).toHaveURL(/\/panel\/envios\?estado=esperando_pago$/);
    await expect(page.locator("article").filter({ hasText: `Pedido #${esperando.numero}` })).toBeVisible();

    await page.goto("/panel/envios?estado=contra_entrega");
    const tarjeta = page.locator("article").filter({ hasText: `Pedido #${ce.numero}` });
    await expect(tarjeta.getByRole("button", { name: "✓ Pagado" })).toBeVisible();
    await expect(tarjeta.getByRole("button", { name: "Entregado y pagado" })).toBeVisible();
  });
});

import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { aprobarPorRpc } from "./helpers/panel-cobro";
import { pedir, sql } from "./helpers/pedido-y-pago";
import { crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";

/**
 * Pruebas E2E de Inventario del panel (`/panel/inventario`) con sesión de
 * administradora. Corren en el proyecto `admin` (reutiliza la sesión de
 * `auth.setup.ts`).
 *
 * REGLA DE ORO: las pruebas de estructura NO MUTAN la base de datos. Verifican
 * la lista, los controles de ajuste rápido y el resaltado de stock bajo; el
 * stepper +/−, el motivo y la nota son estado LOCAL del componente y no tocan
 * la BD mientras no se pulse «Guardar». La única que guarda («guarda un
 * ajuste», B4 T1) lo hace sobre una variante que siembra ella misma y que
 * `limpiarTodo()` borra al final.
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

test.describe("Panel · Inventario · guardar (B4 T1, 0048 §2)", () => {
  test.skip(!credencialesPresentes(), "Necesita Supabase local.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("guarda un ajuste", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const v = await crearVariante({ precio: 300, stock: 2 });
    const [{ sku }] = await sql<{ sku: string }>("select sku from public.variantes where id = $1", [
      v.varianteId,
    ]);

    // 1. La busca por SKU: sale solo ella.
    await page.goto(`/panel/inventario?q=${encodeURIComponent(sku)}`);
    const renglon = renglones(page);
    await expect(renglon).toHaveCount(1);
    await expect(renglon).toContainText(sku);
    await page.waitForLoadState("networkidle");

    // 2. +3 por reabasto con la nota «Llegó caja».
    for (let i = 0; i < 3; i++) await renglon.getByRole("button", { name: "Sumar uno" }).click();
    await renglon.getByLabel("Motivo").selectOption("reabasto");
    await renglon.getByLabel("Nota").fill("Llegó caja");
    await expect(renglon.getByRole("status", { name: "Stock resultante" })).toHaveText("5");
    await renglon.getByRole("button", { name: "Guardar" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sí, ajustar" }).click();

    // 3. En pantalla dice 5.
    await expect(renglon.getByText("✓ Guardado")).toBeVisible();
    await expect(renglon.getByRole("status", { name: "Stock resultante" })).toHaveText("5");

    // 4. En la base: el stock y un movimiento con delta 3, el motivo y la nota.
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(
      await sql<{ delta: number; motivo: string; nota: string | null }>(
        `select delta, motivo::text as motivo, nota from public.movimientos_inventario
          where variante_id = $1`,
        [v.varianteId],
      ),
    ).toEqual([{ delta: 3, motivo: "reabasto", nota: "Llegó caja" }]);

    // 5. −10 por merma: no hay tantas piezas, Guardar se deshabilita y no se toca nada.
    await renglon.getByLabel("Motivo").selectOption("merma");
    for (let i = 0; i < 10; i++) await renglon.getByRole("button", { name: "Restar uno" }).click();
    await expect(renglon.getByRole("alert")).toContainText("No hay tantas piezas");
    await expect(renglon.getByRole("button", { name: "Guardar" })).toBeDisabled();
    expect((await inventarioDe(v.varianteId)).stock_actual).toBe(5);

    // Al recargar: el stock en 5 y el movimiento en «Últimos movimientos».
    await page.reload();
    await expect(
      renglon.getByText("Stock", { exact: true }).locator("xpath=following-sibling::span[1]"),
    ).toHaveText("5");
    await renglon.getByText("Últimos movimientos").click();
    const ultimos = renglon.getByRole("list", { name: "Últimos movimientos" });
    await expect(ultimos.getByRole("listitem")).toHaveCount(1);
    await expect(ultimos.getByRole("listitem")).toContainText("+3");
    await expect(ultimos.getByRole("listitem")).toContainText("Reabasto");
    await expect(ultimos.getByRole("listitem")).toContainText("Llegó caja");
  });
});

test.describe("Panel · Inventario · Paquetes por volver (B4 T2, 0048 §2.3, D11)", () => {
  test.skip(!credencialesPresentes(), "Necesita Supabase local.");
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("un pedido cancelado en camino se registra como «Ya volvió» y la pieza vuelve al inventario", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    // Pedido pagado, enviado y cancelado en camino («El paquete regresó…», 7.4) por la RPC del panel.
    const jefa = await crearAdmin();
    const v = await crearVariante({ precio: 300, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      email: `${MARCA}-b4t2-paquete@saskesita.test`,
      cp: "39300",
    });
    await aprobarPorRpc(jefa, p);
    await sql("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-B4T2' where id = $1", [p.id]);
    const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    const c = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: "paquete_regreso",
      p_destino: "ofrecer_eleccion",
      p_constancia: { medio: "whatsapp", fecha: hoy, telefono_coincide: true, nota: "Ya no quiere el paquete" },
    });
    expect(c.error, c.error?.message).toBeNull();
    expect(await inventarioDe(v.varianteId), "cancelar en camino no repone").toEqual({
      stock_actual: 2,
      stock_reservado: 0,
    });

    // 1. Sale en la lista de Inventario con su guía y lo que vuelve.
    await page.goto("/panel/inventario");
    const lista = page.getByRole("list", { name: "Paquetes por volver" });
    const numero = p.numero.replace(/^#+/, "");
    const paquete = lista.getByRole("listitem").filter({ hasText: `Pedido #${numero}` });
    await expect(paquete).toHaveCount(1);
    await expect(paquete).toContainText("guía GUIA-B4T2");
    await expect(paquete).toContainText("1 pieza(s)");
    await page.waitForLoadState("networkidle");

    // 2. Sin nota no registra nada.
    await paquete.getByRole("button", { name: "Ya volvió" }).click();
    await expect(paquete.getByRole("alert")).toHaveText("Escribe qué pasó con el paquete (de 5 a 300 letras).");
    expect((await inventarioDe(v.varianteId)).stock_actual).toBe(2);

    // 3. Con la nota y la confirmación, la pieza vuelve y el paquete sale de la lista.
    await paquete.getByLabel(/Qué pasó con el paquete/).fill("Volvió por Estafeta, caja completa");
    await paquete.getByRole("button", { name: "Ya volvió" }).click();
    const dialogo = page.getByRole("dialog");
    await expect(dialogo).toContainText("vuelven al inventario");
    await dialogo.getByRole("button", { name: "Sí, continuar" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: `Pedido #${numero}` })).toHaveCount(0);

    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
    const [b] = await sql<{ datos_despues: Record<string, unknown> }>(
      `select datos_despues from public.auditoria_pedidos
        where tabla = 'pedidos' and registro_id = $1 and accion = 'REGRESO_PAQUETE'`,
      [p.id],
    );
    expect(b.datos_despues).toEqual({ volvio: true, nota: "Volvió por Estafeta, caja completa", piezas: 1 });

    // 4. B4 T11: en «Últimos movimientos» la reposición sale con su texto, no con la clave interna.
    const [{ sku }] = await sql<{ sku: string }>("select sku from public.variantes where id = $1", [v.varianteId]);
    await page.goto(`/panel/inventario?q=${encodeURIComponent(sku)}`);
    const renglon = renglones(page);
    await expect(renglon).toHaveCount(1);
    await renglon.getByText("Últimos movimientos").click();
    const ultimos = renglon.getByRole("list", { name: "Últimos movimientos" });
    await expect(ultimos).toContainText("Volvió al inventario desde un pedido cancelado o devuelto");
    await expect(ultimos).not.toContainText("reposicion_cancelacion");
  });
});

/**
 * E2E del botón "Pagado" (cobro en efectivo de un pedido contra entrega, 0033).
 *
 * Recorre lo que hace la dueña: abre el pedido pendiente de cobro, presiona
 * "Pagado", confirma, y el pedido queda pagado con la reserva convertida en
 * venta. Después comprueba que el pedido sigue su flujo normal (se ofrece
 * pasarlo a preparación), que es justo lo que se pidió: el cobro termina la
 * transacción y da pie a lo que sigue.
 *
 * Corre en el proyecto `dinero` (siembra datos); la sesión de admin se carga
 * aquí igual que en `admin-flujo-pedido.dinero.spec.ts`.
 */
import "./helpers/setup-ws";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "./fixtures";
import { admin, anonimo } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes } from "./helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  payloadPedido,
} from "./helpers/siembra";

const SESION_ADMIN = "tests/.auth/admin.json";
const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));

test.use({
  storageState: HAY_SESION_ADMIN ? SESION_ADMIN : { cookies: [], origins: [] },
});

/** Pedido real (misma RPC que el checkout) y su id. */
async function crearPedido(metodo: "contra_entrega" | "transferencia_manual") {
  const v = await crearVariante({ precio: 850, stock: 5 });
  const r = await anonimo().rpc("crear_pedido", {
    payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
      metodo,
      cp: "39300",
    }),
  });
  expect(r.error, r.error?.message).toBeNull();
  const numero = (r.data as { numero: string }).numero;
  const { data } = await admin()
    .from("pedidos")
    .select("id")
    .eq("numero", numero)
    .single();
  return { v, numero, id: data!.id as string };
}

test.describe("E2E · cobro en efectivo contra entrega (botón Pagado)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("'Pagado' cierra el cobro y el pedido sigue su flujo normal", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const p = await crearPedido("contra_entrega");
    expect(await inventarioDe(p.v.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });

    // El botón pide confirmación: se acepta.
    await aceptarConfirmaciones(page);

    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(
      page.getByRole("heading", { name: `Pedido #${p.numero}`, level: 1 }),
    ).toBeVisible();
    await expect(
      page.locator("header").getByText("Pendiente de pago", { exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Cobro contra entrega")).toBeVisible();

    // El clic puede caer antes de que el panel hidrate: se reintenta hasta que
    // la insignia cambie. La RPC es idempotente, así que un doble clic es inocuo.
    await expect(async () => {
      const insignia = page
        .locator("header")
        .getByText("Pagado", { exact: true });
      if ((await insignia.count()) === 0) {
        await page
          .getByRole("button", { name: "✓ Pagado" })
          .click({ timeout: 2_000 })
          .catch(() => {});
      }
      await expect(insignia).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 45_000 });

    // BD: pedido pagado, cobro aprobado y la pieza apartada pasa a venta.
    const { data: ped } = await admin()
      .from("pedidos")
      .select("estado")
      .eq("id", p.id)
      .single();
    expect(ped!.estado).toBe("pagado");
    const { data: pago } = await admin()
      .from("pagos")
      .select("tipo, estado")
      .eq("pedido_id", p.id)
      .single();
    expect(pago).toEqual({ tipo: "contra_entrega", estado: "aprobado" });
    expect(await inventarioDe(p.v.varianteId)).toEqual({
      stock_actual: 4,
      stock_reservado: 0,
    });

    // UI: el cobro ya no se ofrece y el pedido puede seguir su flujo.
    await expect(page.getByText("Cobro contra entrega")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: /En preparación/ }),
    ).toBeVisible();
  });

  test("un pedido por transferencia NO muestra el botón 'Pagado'", async ({
    page,
  }) => {
    const p = await crearPedido("transferencia_manual");
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(
      page.getByRole("heading", { name: `Pedido #${p.numero}`, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText("Cobro contra entrega")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "✓ Pagado" })).toHaveCount(0);
  });
});

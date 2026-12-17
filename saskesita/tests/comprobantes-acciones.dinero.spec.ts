/**
 * E2E · acciones de una ronda en «Comprobantes» (3i): aprobar (monto que
 * coincide, de menos y de más), rechazar con motivo, cerrar sin aviso y la
 * reactivación de un tardío por plazo y la bloqueada cuando la clienta canceló.
 * Verifica en la UI y en la BD.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import {
  adjuntarArchivo,
  aprobarEnTarjeta,
  ESTADO_SESION,
  HAY_SESION_ADMIN,
  PNG_1X1,
  rechazarEnTarjeta,
  tarjetaDe,
} from "./helpers/panel-cobro";
import { vencerPago } from "./helpers/pedido-confiable";
import {
  avisosDePedido,
  cancelarComo,
  compensacionesDe,
  comprobantesDe,
  pagoDe,
  pedidoDe,
  pedir,
  sql,
} from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

/** Hoy en hora del Centro, `AAAA-MM-DD` (los helpers que ya la tienen importan vitest). */
const hoyCentro = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

test.describe("E2E · Comprobantes (acciones de ronda)", () => {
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

  test("Aprobar con el monto que coincide surte el pedido", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 700, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    await aprobarEnTarjeta(tarjetaDe(page, p.numero));

    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
  });

  test("Si el monto no coincide: de menos es error y de más nace la compensación del excedente", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 800, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");
    const monto = Number((await pagoDe(p.pagoId)).monto);

    await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "✓ Aprobar" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByRole("button", { name: "Confirmar aprobación" })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });

    await tarjeta.getByLabel(/¿El monto coincide\?/).uncheck();
    await tarjeta.getByLabel("Monto recibido").fill(String(monto - 50));
    await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
    await expect(tarjeta.getByRole("alert")).toBeVisible();
    expect((await pagoDe(p.pagoId)).estado).toBe("pendiente");

    await tarjeta.getByLabel("Monto recibido").fill(String(monto + 50));
    await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });
    expect(Number((await pagoDe(p.pagoId)).monto_recibido)).toBe(monto + 50);
    expect((await compensacionesDe(p.id)).map((c) => c.causa)).toContain("excedente");
  });

  test("Rechazar con motivo devuelve el pedido a pendiente, conserva la reserva y suma un intento", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 560, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    await rechazarEnTarjeta(tarjetaDe(page, p.numero), "La imagen no se lee bien");

    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    expect((await pagoDe(p.pagoId)).estado).toBe("pendiente");
    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["rechazado"]);
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 1 });

    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`);
    await expect(
      tarjetaDe(page, p.numero).getByText("Intento 2 de 3 · último motivo: La imagen no se lee bien"),
    ).toBeVisible();
  });

  test("En Pagos tardíos, la administradora cierra sin aviso una ronda duplicada", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 590, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // B3 T5 (0047): «Cerrar sin aviso» solo en tardíos (SOLO_TARDIOS en un pedido abierto).
    await vencerPago(p.pagoId);
    await sql("select public.liberar_reservas_vencidas()");
    expect((await pedidoDe(p.id)).cancelado_origen).toBe("plazo");
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pestana=tardios&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Cerrar sin aviso" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByLabel("Motivo del cierre")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await tarjeta.getByLabel("Motivo del cierre").selectOption("duplicado");
    await tarjeta.getByLabel("Nota interna").fill("Ya lo aprobé en otro pedido");
    await tarjeta.getByRole("button", { name: "Confirmar cierre" }).click();
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });

    expect((await comprobantesDe(p.pagoId)).map((c) => c.estado_revision)).toEqual(["archivado"]);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await avisosDePedido(p.id)).map((a) => a.tipo)).not.toContain("comprobante_rechazado");
  });

  test("En Pagos tardíos, un pedido cancelado por plazo se reactiva al aprobar (§10 caso 8)", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 620, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // El camino real: el plazo vence y el proceso lo cancela con origen «plazo» y libera la reserva.
    await vencerPago(p.pagoId);
    await sql("select public.liberar_reservas_vencidas()");
    expect((await pedidoDe(p.id)).cancelado_origen).toBe("plazo");
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pestana=tardios&pedido=${p.id}`);
    // B3 T7 (0047): reactivar un tardío pide la fecha de la transferencia.
    await aprobarEnTarjeta(tarjetaDe(page, p.numero), hoyCentro());

    expect(await pedidoDe(p.id)).toMatchObject({ estado: "pagado", cancelado_origen: null });
    expect(await pagoDe(p.pagoId)).toMatchObject({ estado: "aprobado", fecha_transferencia: hoyCentro() });
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
  });

  test("En Pagos tardíos, si la clienta canceló, «Reactivar» está deshabilitado con su motivo", async ({ page }) => {
    const v = await crearVariante({ precio: 610, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(p.id, "clienta");
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pestana=tardios&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(tarjeta.getByRole("button", { name: "✓ Reactivar" })).toBeDisabled();
    await expect(tarjeta.getByText("La clienta canceló: registra el pago y compénsalo.")).toBeVisible();
    await expect(tarjeta.getByRole("button", { name: "Registrar el pago y compensar" })).toBeEnabled();
  });
});

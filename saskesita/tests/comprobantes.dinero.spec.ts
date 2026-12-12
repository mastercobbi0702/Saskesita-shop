/**
 * E2E · «Comprobantes» (3i, spec pedido confiable §8.1), solo lectura: las
 * cuatro pestañas, la tarjeta con su ronda y el visor (imagen con zoom, sin
 * archivo y archivo que no carga). Siembra con las RPC de la 0036 y limpia por
 * MARCA. Se salta sin Supabase local o sin la sesión de admin.
 */
import "./helpers/setup-ws";
import { randomUUID } from "node:crypto";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import {
  adjuntarArchivo,
  ESTADO_SESION,
  HAY_SESION_ADMIN,
  loViEnMiBancoRpc,
  PNG_1X1,
  tarjetaDe,
} from "./helpers/panel-cobro";
import { cancelarComo, pedir, rondaDe } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Comprobantes (lectura)", () => {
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

  test("Por revisar muestra la ronda con su imagen, el zoom y el aviso de archivo repetido", async ({ page }) => {
    const v = await crearVariante({ precio: 610, stock: 5 });
    const a = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const b = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, a, PNG_1X1, "image/png", "png");
    await adjuntarArchivo(jefa, b, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pedido=${a.id}`);
    await expect(page.getByRole("heading", { name: "Comprobantes", level: 1 })).toBeVisible();
    const tarjeta = tarjetaDe(page, a.numero);
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta.getByText(/Ronda 1 · 1 comprobante\(s\)/)).toBeVisible();
    await expect(tarjeta.getByText(/Pago de pedido/)).toBeVisible();
    await expect(tarjeta.getByText("⚠ Mismo archivo que otro pedido")).toBeVisible();
    const img = tarjeta.getByRole("img", { name: "Comprobante de pago" });
    await expect(img).toBeVisible();
    await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Ampliar comprobante" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByRole("button", { name: "Reducir comprobante" })).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
  });

  test("distingue «sin archivo» de un archivo que no se pudo cargar", async ({ page }) => {
    const v = await crearVariante({ precio: 520, stock: 5 });
    const sinArchivo = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const roto = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await loViEnMiBancoRpc(jefa, sinArchivo, "La vi en BBVA a las 10:15");
    await adjuntarArchivo(jefa, roto, Buffer.from("esto no es una imagen"), "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pedido=${sinArchivo.id}`);
    await expect(
      tarjetaDe(page, sinArchivo.numero).getByText("Sin archivo (nota: La vi en BBVA a las 10:15)"),
    ).toBeVisible();

    await page.goto(`/panel/validacion-pagos?pedido=${roto.id}`);
    await expect(
      tarjetaDe(page, roto.numero).getByRole("alert").filter({ hasText: "No se pudo cargar el comprobante." }),
    ).toBeVisible();
  });

  test("Esperando pago lista el pago sin ronda y Archivados el comprobante rechazado", async ({ page }) => {
    const v = await crearVariante({ precio: 450, stock: 5 });
    const esperando = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const rechazado = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, rechazado, PNG_1X1, "image/png", "png");
    const r = await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: rechazado.pagoId,
      p_comprobante_ids: await rondaDe(rechazado.pagoId),
      p_motivo: "No se ve el monto",
    });
    expect(r.error, r.error?.message).toBeNull();

    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${esperando.id}`);
    const tarjeta = tarjetaDe(page, esperando.numero);
    await expect(tarjeta.getByText(/Pago de pedido/)).toBeVisible();
    await expect(tarjeta.getByText(/^Vence el /)).toBeVisible();

    await page.goto(`/panel/validacion-pagos?pestana=archivados&pedido=${rechazado.id}`);
    await expect(tarjetaDe(page, rechazado.numero).getByText(/Rechazado el .* · No se ve el monto/)).toBeVisible();
  });

  test("Pagos tardíos marca «La clienta canceló»", async ({ page }) => {
    const v = await crearVariante({ precio: 480, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(p.id, "clienta");
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/validacion-pagos?pestana=tardios&pedido=${p.id}`);
    await expect(tarjetaDe(page, p.numero).getByText("La clienta canceló", { exact: true })).toBeVisible();
  });

  test("una lista sin resultados muestra el estado vacío, no un error", async ({ page }) => {
    await page.goto(`/panel/validacion-pagos?pedido=${randomUUID()}`);
    await expect(page.getByText("No hay comprobantes por revisar.")).toBeVisible();
    // Solo el error de la lista: desde la Tarea 9 el banner de alertas_panel
    // (role="alert") puede estar encendido por datos de otras suites.
    await expect(
      page.getByRole("main").getByRole("alert").filter({ hasText: "No se pudo cargar esta lista" }),
    ).toHaveCount(0);
  });
});

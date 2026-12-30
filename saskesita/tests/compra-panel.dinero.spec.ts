/**
 * B7-bis T4 · El cobro en el panel, de la pantalla a la base (área 3 de la matriz, «Compra y pago»):
 *  - F9/4 · una clave de rastreo que ya se usó en otro pago: el panel lo dice y no aprueba; con
 *    otra clave aprueba.
 *  - F9/7 · después de aprobar la transferencia, la clienta ve «Pago verificado» en «Mi pedido».
 *  - F9/10 · «Extender en bloque» desde su formulario: amplía los que vencen en 24 h y salta el
 *    que tiene un comprobante en revisión, el que vence más tarde y el cancelado.
 *  - F9/13 · con su propia sesión: la auxiliar aprueba y rechaza, pero no compensa un pedido abierto,
 *    no extiende en bloque ni cierra sin aviso; el almacén no entra a «Comprobantes» ni abre un archivo.
 * Proyecto `dinero` con la sesión de admin de auth.setup; cada contexto lleva su IP (R14).
 * «Extender en bloque» toca todos los pagos de la base que vencen en 24 h: corre con el candado
 * exclusivo de la configuración (tests/fixtures.ts), sin otras pruebas a la vez.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { adjuntarArchivo, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1, tarjetaDe } from "./helpers/panel-cobro";
import {
  borrarSubidasDePrueba,
  conComprobante,
  consultaPg,
  pedidoConToken,
  vencerHastaCancelar,
} from "./helpers/pedido-confiable";
import { cancelarComo, comprobantesDe, pagoDe, pedidoDe, rondaDe } from "./helpers/pedido-y-pago";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

/** `vence_en` del pago con el reloj de la base (el del contenedor puede ir atrás del de la Mac). */
async function venceEn(pagoId: string, intervalo: string): Promise<number> {
  const [f] = await consultaPg<{ vence: Date }>(
    "update public.pagos set vence_en = now() + $2::interval where id = $1 returning vence_en as vence",
    [pagoId, intervalo],
  );
  return f.vence.getTime();
}
const venceDe = async (pagoId: string) =>
  (await consultaPg<{ vence: Date }>("select vence_en as vence from public.pagos where id = $1", [pagoId]))[0].vence.getTime();

test.describe("E2E · el cobro en el panel, de la pantalla a la base (B7-bis T4, área 3)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  const subidas: string[] = [];
  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await borrarSubidasDePrueba(subidas);
    await limpiarTodo();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });

  test("una clave de rastreo ya usada: el panel lo dice y no aprueba; con otra aprueba y la clienta ve «Pago verificado» (F9/4, F9/7)", async ({
    page,
    browser,
  }) => {
    test.setTimeout(90_000);
    const primero = await pedidoConToken();
    const segundo = await pedidoConToken();
    const clave = `${MARCA}-RASTREO-${primero.numero}`;
    await conComprobante(primero.pagoId);
    const r = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: primero.pagoId,
      p_comprobante_ids: await rondaDe(primero.pagoId),
      p_monto_recibido: Number((await pagoDe(primero.pagoId)).monto),
      p_referencia: clave,
    });
    expect(r.error, r.error?.message).toBeNull();
    await conComprobante(segundo.pagoId);

    await page.goto(`/panel/validacion-pagos?pedido=${segundo.id}`);
    const tarjeta = tarjetaDe(page, segundo.numero);
    const campo = tarjeta.getByLabel("Clave de rastreo (opcional)");
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "✓ Aprobar" }).click({ timeout: 2_000 });
      await expect(campo).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await campo.fill(clave);
    await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
    // (El otro aviso de la tarjeta es la imagen de prueba, que no existe en Storage.)
    await expect(
      tarjeta.getByRole("alert").filter({ hasText: /^Esa referencia ya se registró en otro pago\.$/ }),
    ).toBeVisible();
    expect(await pagoDe(segundo.pagoId)).toMatchObject({ estado: "pendiente", referencia_externa: null });
    expect((await pedidoDe(segundo.id)).estado).toBe("por_validar");
    expect((await comprobantesDe(segundo.pagoId)).map((c) => c.estado_revision)).toEqual(["en_revision"]);

    // Con la clave buena, sí.
    const buena = `${MARCA}-RASTREO-${segundo.numero}`;
    await campo.fill(buena);
    await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
    await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });
    expect(await pagoDe(segundo.pagoId)).toMatchObject({ estado: "aprobado", referencia_externa: buena });
    expect((await pedidoDe(segundo.id)).estado).toBe("pagado");

    // F9/7: la clienta abre su enlace y ve que su pago ya se verificó.
    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await contexto.newPage();
      await clienta.goto(`/p/${segundo.token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${segundo.numero}$`));
      const sigue = clienta.getByRole("region", { name: "Lo que sigue" });
      await expect(sigue.getByText("Verificamos tu pago. Pronto preparamos tu pedido.", { exact: true })).toBeVisible();
      await expect(
        clienta.getByRole("region", { name: "Cómo va tu pedido" }).locator('li[aria-current="step"]'),
      ).toContainText("Pago verificado");
      await expect(clienta.getByRole("heading", { name: "Completa tu transferencia" })).toHaveCount(0);
      await expect(clienta.getByRole("heading", { name: "Comprobante en revisión" })).toHaveCount(0);
      // En «Lo que sigue»: con la tienda encendida, la caja de «Mensajes con la tienda» trae su propio input de fotos.
      await expect(sigue.locator('input[type="file"]')).toHaveCount(0);
    } finally {
      await contexto.close();
    }
  });

  test("la auxiliar aprueba y rechaza pero no compensa, no extiende en bloque ni cierra sin aviso; el almacén no entra ni abre archivos (F9/13)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(150_000);
    const origen = new URL(baseURL!).origin;
    const auxiliar = await crearAdmin("auxiliar");
    const almacen = await crearAdmin("almacen");

    const abierto = await pedidoConToken();
    subidas.push(await adjuntarArchivo(jefa, { ...abierto, respuesta: {} }, PNG_1X1, "image/png", "png"));
    const [comprobante] = await comprobantesDe(abierto.pagoId);
    // Un pago tardío: venció, el proceso lo canceló por plazo y después llegó su comprobante.
    const tardio = await pedidoConToken();
    await consultaPg("update public.pagos set vence_en = now() - interval '1 minute' where id = $1", [tardio.pagoId]);
    await vencerHastaCancelar(tardio.id);
    expect((await pedidoDe(tardio.id)).cancelado_origen).toBe("plazo");
    await conComprobante(tardio.pagoId);

    await test.step("el almacén: «Comprobantes» lo regresa a /panel y el archivo de un comprobante le responde 403", async () => {
      const contexto = await nuevoContexto(browser);
      try {
        const pg = await contexto.newPage();
        await entrarPorPantalla(pg, almacen.email, almacen.password);
        await expect(pg).toHaveURL(`${origen}/panel`);
        await pg.goto(`/panel/validacion-pagos?pedido=${abierto.id}`);
        await expect(pg).toHaveURL(`${origen}/panel`);
        const archivo = await pg.request.get(`/panel/comprobantes/${comprobante.id}/archivo`, { maxRedirects: 0 });
        expect(archivo.status()).toBe(403);
      } finally {
        await contexto.close();
      }
    });

    const contexto = await nuevoContexto(browser);
    try {
      const pg = await contexto.newPage();
      await entrarPorPantalla(pg, auxiliar.email, auxiliar.password);
      await expect(pg).toHaveURL(`${origen}/panel`);

      await test.step("la auxiliar sí abre el archivo (302 a la URL firmada)", async () => {
        const archivo = await pg.request.get(`/panel/comprobantes/${comprobante.id}/archivo`, { maxRedirects: 0 });
        expect(archivo.status()).toBe(302);
        expect(archivo.headers().location).toContain("/storage/v1/object/sign/comprobantes/");
      });

      await test.step("pedido abierto: «✓ Aprobar» y «✕ Rechazar», sin «Registrar el pago y compensar»", async () => {
        await pg.goto(`/panel/validacion-pagos?pedido=${abierto.id}`);
        await pg.waitForLoadState("networkidle");
        const tarjeta = tarjetaDe(pg, abierto.numero);
        await expect(tarjeta.getByRole("button", { name: "✓ Aprobar" })).toBeVisible();
        await expect(tarjeta.getByRole("button", { name: "✕ Rechazar" })).toBeVisible();
        await expect(tarjeta.getByRole("button", { name: "Registrar el pago y compensar" })).toHaveCount(0);
        await expect(tarjeta.getByRole("button", { name: "Cerrar sin aviso" })).toHaveCount(0);
      });

      await test.step("«Esperando pago» sin «Extender en bloque»", async () => {
        await pg.goto("/panel/validacion-pagos?pestana=esperando");
        await pg.waitForLoadState("networkidle");
        await expect(pg.getByRole("heading", { level: 1, name: "Comprobantes" })).toBeVisible();
        // El subtítulo sale con la lista ya cargada (donde iría el botón).
        await expect(pg.getByText(/^\d+ pago\(s\) esperando$/)).toBeVisible();
        await expect(
          pg.getByRole("navigation", { name: "Pestañas de comprobantes" }).getByRole("link", { name: "Esperando pago" }),
        ).toHaveAttribute("aria-current", "page");
        await expect(pg.getByRole("button", { name: "Extender en bloque" })).toHaveCount(0);
      });

      await test.step("«Pagos tardíos»: «✓ Reactivar» y «Registrar el pago y compensar», sin «Cerrar sin aviso»", async () => {
        await pg.goto(`/panel/validacion-pagos?pestana=tardios&pedido=${tardio.id}`);
        await pg.waitForLoadState("networkidle");
        const tarjeta = tarjetaDe(pg, tardio.numero);
        await expect(tarjeta.getByRole("button", { name: "✓ Reactivar" })).toBeVisible();
        await expect(tarjeta.getByRole("button", { name: "Registrar el pago y compensar" })).toBeVisible();
        await expect(tarjeta.getByRole("button", { name: "Cerrar sin aviso" })).toHaveCount(0);
      });

      await test.step("la auxiliar rechaza con su sesión y la base lo registra", async () => {
        await pg.goto(`/panel/validacion-pagos?pedido=${abierto.id}`);
        await pg.waitForLoadState("networkidle");
        const tarjeta = tarjetaDe(pg, abierto.numero);
        await expect(tarjeta).toBeVisible();
        await expect(async () => {
          await tarjeta.getByRole("button", { name: "✕ Rechazar" }).click({ timeout: 2_000 });
          await expect(tarjeta.getByLabel("Motivo (lo verá la clienta)")).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        await tarjeta.getByLabel("Motivo (lo verá la clienta)").fill("La imagen no se lee bien");
        await tarjeta.getByRole("button", { name: "Confirmar rechazo" }).click();
        await expect(tarjeta).toHaveCount(0, { timeout: 15_000 });
        const [c] = await comprobantesDe(abierto.pagoId);
        expect(c).toMatchObject({ estado_revision: "rechazado", motivo_rechazo: "La imagen no se lee bien" });
        expect(await pagoDe(abierto.pagoId)).toMatchObject({ estado: "pendiente" });
        expect((await pedidoDe(abierto.id)).estado).toBe("pendiente_pago");
      });
    } finally {
      await contexto.close();
    }
  });

  test.describe("«Extender en bloque» (toca toda la base: candado exclusivo)", () => {
    test.use({ configGlobal: "exclusivo" });

    test("desde su formulario amplía los que vencen en 24 h y salta el que está en revisión, el lejano y el cancelado (F9/10)", async ({
      page,
    }) => {
      test.setTimeout(90_000);
      const dentro = await pedidoConToken();
      const enRevision = await pedidoConToken();
      const lejos = await pedidoConToken();
      const cancelado = await pedidoConToken();
      const antes = {
        dentro: await venceEn(dentro.pagoId, "10 hours"),
        enRevision: await venceEn(enRevision.pagoId, "10 hours"),
        lejos: await venceEn(lejos.pagoId, "30 hours"),
        cancelado: await venceEn(cancelado.pagoId, "10 hours"),
      };
      await conComprobante(enRevision.pagoId);
      await cancelarComo(cancelado.id, "panel");

      const alertas: string[] = [];
      page.on("dialog", (d) => {
        alertas.push(d.message());
        void d.accept();
      });
      await page.goto("/panel/validacion-pagos?pestana=esperando");
      const horas = page.getByLabel("Horas (1 a 48)");
      await expect(async () => {
        await page.getByRole("button", { name: "Extender en bloque" }).click({ timeout: 2_000 });
        await expect(horas).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });

      // La pantalla revisa antes de preguntar: horas fuera de rango y motivo corto.
      const error = (texto: string) => page.getByRole("main").getByRole("alert").filter({ hasText: texto });
      await horas.fill("49");
      await page.getByLabel("Motivo", { exact: true }).fill("Se cayó la subida de archivos");
      await page.getByRole("button", { name: "Confirmar", exact: true }).click();
      await expect(error("Elige entre 1 y 48 horas.")).toBeVisible();
      await horas.fill("6");
      await page.getByLabel("Motivo", { exact: true }).fill("Ups");
      await page.getByRole("button", { name: "Confirmar", exact: true }).click();
      await expect(error("Escribe el motivo (5 caracteres o más).")).toBeVisible();
      expect(await venceDe(dentro.pagoId)).toBe(antes.dentro);

      await page.getByLabel("Motivo", { exact: true }).fill("Se cayó la subida de archivos");
      await page.getByRole("button", { name: "Confirmar", exact: true }).click();
      // El diálogo del panel dice qué va a pasar antes de tocar la base.
      const dialogo = page.locator("dialog[data-confirmacion][open]");
      await expect(dialogo).toContainText(
        "¿Extender 6 h todos los pagos por transferencia que vencen en las próximas 24 h? Se saltan los que tienen un comprobante en revisión o ya llegaron al tope de 7 días.",
      );
      expect(await venceDe(dentro.pagoId)).toBe(antes.dentro);
      const recarga = page.waitForEvent("load", { timeout: 30_000 });
      await dialogo.locator("[data-confirmar]").click();
      await recarga;
      // El resumen sale antes de la recarga: cuenta los de toda la base, no solo los de esta prueba.
      expect(alertas).toHaveLength(1);
      expect(alertas[0]).toMatch(/^Se (amplió 1 pago|ampliaron \d+ pagos)\.$/);

      expect(await venceDe(dentro.pagoId)).toBe(antes.dentro + 6 * 3_600_000);
      expect(await venceDe(enRevision.pagoId)).toBe(antes.enRevision);
      expect(await venceDe(lejos.pagoId)).toBe(antes.lejos);
      expect(await venceDe(cancelado.pagoId)).toBe(antes.cancelado);
      const [bitacora] = await consultaPg<{ horas: number; motivo: string }>(
        `select (datos_despues ->> 'horas')::int as horas, datos_despues ->> 'motivo' as motivo
           from public.auditoria_pedidos where tabla = 'pagos' and registro_id = $1 and accion = 'EXTENDER_PLAZO'`,
        [dentro.pagoId],
      );
      expect(bitacora).toEqual({ horas: 6, motivo: "Se cayó la subida de archivos" });
    });
  });
});

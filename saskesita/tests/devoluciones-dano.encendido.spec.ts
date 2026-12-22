/**
 * B4 T5 · C/H3 (T&C 8.4 y 8.5) de punta a punta, con la tienda encendida:
 *  1. pedido entregado y devolución pedida por la clienta desde «Mi pedido»;
 *  2. en el panel, «Recibir con descuento por daño» con $60 sobre una pieza de $250
 *     (tope del 20 %: $50): «El descuento pasa del tope…» y la base no cambia (ni
 *     quedan fotos en el bucket);
 *  3. con $40, foto y motivo: «Compensación por $…» (lo pagado, con el envío de ida
 *     porque vuelve todo el pedido, menos los $40);
 *  4. en la base: compensada con su descuento y su foto; el aviso devolucion_recibida
 *     vivo con `datos.fotos`; «Mi pedido» muestra el descuento, el motivo y Profeco.
 * La bandeja de avisos queda en pausa (encenderTienda): no se manda ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/devoluciones-dano.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { admin, crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, rpcServidor } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión (`nuevoContexto`), por su enlace privado.
test.use({ storageState: ESTADO_SESION });

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
/** Un JPEG mínimo (SOI, APP0 «JFIF», EOI): pasa la firma de bytes y el filtro del bucket. */
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const MOTIVO = "Rayón profundo en el frente de la caja";
const PROFECO =
  "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";

interface DevLeida {
  id: string;
  estado: string;
  descuento_dano: number | null;
  descuento_motivo: string | null;
  fotos_dano: string[] | null;
}

/** Envía el formulario y confirma en el diálogo del panel. */
async function recibirConDescuento(page: Page, form: Locator, monto: number) {
  await form.getByLabel("Descuento por el daño (pesos)").fill(String(monto));
  await form.getByRole("button", { name: "Recibir con descuento" }).click();
  const dialogo = page.locator("dialog[data-confirmacion][open]");
  await expect(dialogo).toContainText(`Se descuentan ${mxn(monto)} por daño`);
  await expect(dialogo).toContainText("La pieza no vuelve al inventario");
  await dialogo.locator("[data-confirmar]").click();
}

test.describe("E2E · devolución con descuento por daño (B4 T5, C/H3)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await apagarTienda();
    // limpiarTodo borra también las fotos del daño del bucket `devoluciones` (B4 T5).
    await limpiarTodo();
  });

  test("tope, descuento con foto y motivo, aviso con las fotos y «Mi pedido»", async ({ page, browser }) => {
    test.setTimeout(240_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    const principal = clienta.getByRole("main");

    // 1. Pedido de una pieza de $250, pagado y entregado; la clienta pide la devolución.
    const v = await crearVariante({ precio: 250, stock: 5 });
    const r = await admin().rpc("crear_pedido", {
      payload: { ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]), acepta_terminos: true },
    });
    expect(r.error).toBeNull();
    const { numero, token } = r.data as { numero: string; token: string };
    const [p] = await consultaPg<{ id: string; pago_id: string; total: string }>(
      `select p.id, g.id as pago_id, p.total::text as total from public.pedidos p
         join public.pagos g on g.pedido_id = p.id where p.numero = $1`,
      [numero],
    );
    const total = Number(p.total);
    await aprobarPorRpc(jefa, { id: p.id, numero, pagoId: p.pago_id, respuesta: {} });
    await consultaPg("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-B4T5' where id = $1", [p.id]);
    await consultaPg(
      "update public.pedidos set estado = 'entregado', entregado_en = now() - interval '1 hour' where id = $1",
      [p.id],
    );

    await test.step("1. La clienta pide la devolución desde «Mi pedido»", async () => {
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${numero}$`));
      await principal.getByRole("button", { name: "Quiero devolverlo" }).click();
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
      // El código llega por correo; aquí se pide uno nuevo con el servidor (invalida el anterior).
      await expect
        .poll(async () =>
          (await consultaPg<{ n: number }>(
            "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = 'cancelar_compra'",
            [p.id],
          ))[0].n,
        )
        .toBeGreaterThan(0);
      const { codigo } = await rpcServidor<{ codigo: string }>("solicitar_codigo_cancelacion", {
        p_numero: numero,
        p_token: token,
        p_auth_uid: null,
      });
      await principal.getByLabel("Código de 6 dígitos").fill(codigo);
      await principal.getByRole("button", { name: "Confirmar la devolución" }).click();
      // «Registramos…» del botón o, ya refrescado, la caja «Tu devolución».
      await expect(principal).toContainText(/(Registramos|Recibimos) tu solicitud de devolución/);
    });

    const [{ id: devId }] = await consultaPg<{ id: string }>(
      "select id from public.devoluciones where pedido_id = $1 and estado = 'solicitada'",
      [p.id],
    );
    const devolucion = async () =>
      (
        await consultaPg<DevLeida>(
          `select id, estado, descuento_dano::float8 as descuento_dano, descuento_motivo, fotos_dano
             from public.devoluciones where id = $1`,
          [devId],
        )
      )[0];
    const fotosEnElBucket = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int n from storage.objects where bucket_id = 'devoluciones' and name like $1",
          [`${devId}/%`],
        )
      )[0].n;

    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    await page.waitForLoadState("networkidle");
    const tarjeta = page.getByRole("article", { name: `Pedido #${numero}` });
    await tarjeta.getByText("Recibir con descuento por daño", { exact: true }).click();
    const form = tarjeta
      .locator("details")
      .filter({ has: page.getByText("Recibir con descuento por daño", { exact: true }) });
    await expect(form).toContainText(`Tope: ${mxn(50)} (20 % de ${mxn(250)}, lo pagado por esas piezas).`);
    await form.getByLabel(/Fotos del daño/).setInputFiles({ name: "dano.jpg", mimeType: "image/jpeg", buffer: JPG });
    await form.getByLabel("Motivo del descuento (lo lee la clienta)").fill(MOTIVO);

    await test.step("2. $60 sobre $250 pasa del tope ($50): la base no cambia", async () => {
      await recibirConDescuento(page, form, 60);
      await expect(form.getByRole("alert")).toContainText("El descuento pasa del tope permitido para esas piezas.");
      expect(await devolucion()).toEqual({
        id: devId,
        estado: "solicitada",
        descuento_dano: null,
        descuento_motivo: null,
        fotos_dano: null,
      });
      // La foto que se subió para este intento no queda huérfana.
      expect(await fotosEnElBucket()).toBe(0);
    });

    await test.step("3. $40 con foto y motivo: «Compensación por …»", async () => {
      await recibirConDescuento(page, form, 40);
      // Vuelve todo el pedido: lo pagado, con el envío de ida (T&C 8.5), menos los $40.
      // filter: con el loading.tsx del panel queda además una copia vacía en el bloque que llega por streaming.
      await expect(page.locator("[data-aviso-recarga]").filter({ hasText: "Compensación por" })).toContainText(
        `Compensación por ${mxn(total - 40)}.`,
      );
      await expect(tarjeta).toHaveCount(0);
    });

    await test.step("4. En la base y en «Mi pedido»", async () => {
      const d = await devolucion();
      expect(d).toMatchObject({ estado: "compensada", descuento_dano: 40, descuento_motivo: MOTIVO });
      expect(d.fotos_dano).toHaveLength(1);
      expect(d.fotos_dano?.[0]).toMatch(new RegExp(`^${devId}/[0-9a-f-]{36}\\.jpg$`));
      expect(await fotosEnElBucket()).toBe(1);

      const avisos = await consultaPg<{ datos: Record<string, unknown>; descartado_en: Date | null }>(
        "select datos, descartado_en from public.avisos where pedido_id = $1 and tipo = 'devolucion_recibida'",
        [p.id],
      );
      expect(avisos).toHaveLength(1);
      expect(avisos[0].descartado_en).toBeNull();
      expect(avisos[0].datos).toMatchObject({ descuento_dano: 40, motivo_dano: MOTIVO, fotos: d.fotos_dano });

      await clienta.reload();
      await expect(principal).toContainText(`Descontamos ${mxn(40)} por daño: ${MOTIVO}.`);
      await expect(principal).toContainText(PROFECO);
    });

    // B7-bis T1 (2 y 3): la invitada elige saldo a favor por WhatsApp; la dueña lo registra. Queda
    // pendiente de cuenta, con su correo de cómo reclamarlo, y «Tu devolución» ya no dice «Tu reembolso
    // está en proceso» (antes lo decía con el saldo a favor ya dado).
    await test.step("5. Saldo a favor por WhatsApp: correo y «Tu devolución» dicen lo que pasó", async () => {
      const [{ id: compId }] = await consultaPg<{ id: string }>(
        "select compensacion_id as id from public.devoluciones where id = $1",
        [devId],
      );
      const r = await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: compId,
        p_opcion: "credito",
        p_clabe: null,
        p_titular: null,
        p_banco: null,
        p_telefono_coincide: true,
        p_nota: "Prefiere saldo a favor (B7-bis T1)",
      });
      expect(r.error, r.error?.message).toBeNull();
      expect(r.data).toMatchObject({ ok: true, estado: "credito_pendiente_cuenta" });
      const [k] = await consultaPg<{ credito: number; avisos: number }>(
        `select c.monto_credito::float8 as credito,
                (select count(*)::int from public.avisos a
                  where a.pedido_id = c.pedido_id and a.tipo = 'credito_emitido' and public._premisa_aviso(a)) as avisos
           from public.compensaciones c where c.id = $1`,
        [compId],
      );
      expect(k).toEqual({ credito: total - 40, avisos: 1 });

      await clienta.reload();
      await expect(principal.getByRole("heading", { name: `Tienes ${mxn(total - 40)} de saldo a favor` })).toBeVisible();
      const caja = principal.locator("div").filter({ has: clienta.getByRole("heading", { name: "Tu devolución" }) }).last();
      await expect(caja).toContainText("Recibimos tu pieza. Te devolvimos tu dinero como saldo a favor.");
      await expect(caja).not.toContainText("en proceso");
    });

    await contexto.close();
  });
});

/**
 * B3 T15 (inv:compra-pago/F2/7, F8/9, F8/10, F8/12, F9/7 y F10/1) · Los plazos
 * de una transferencia con la tienda encendida, de punta a punta:
 *  1. «Mi pedido» por enlace muestra la fecha límite de `pagos.vence_en`, en
 *     hora del Centro;
 *  2. a 23 h del plazo, el proceso automático (`/api/cron/liberar-reservas`)
 *     encola el recordatorio de 24 h (la bandeja está en pausa: no se envía);
 *  3. la auxiliar rechaza el comprobante y la clienta ve el motivo, el plazo
 *     nuevo y los intentos que le quedan;
 *  4. con el plazo vencido y su recordatorio sin salir (bandeja en pausa), el
 *     proceso recorre el plazo 24 h dos veces (B7-ter T1, D-c; T&C 4.2); a la
 *     tercera cancela por plazo, libera la reserva y encola `cancelado_plazo`
 *     con las rondas rechazadas; la clienta ve la ventana del pago tardío;
 *  5. el comprobante tardío entra en revisión, se avisa a las dos y sale en
 *     «Pagos tardíos».
 * El proceso automático cancela TODO lo vencido de la base local: corre sola.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/transferencia-plazos.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin, crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { PNG_1X1 } from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg } from "./helpers/pedido-confiable";
import { rondaDe } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo, payloadPedido } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

/**
 * La fecha como la pinta la tienda web (`fechaHoraCentro`), armada aquí con
 * Intl `es-MX` en America/Mexico_City para no depender del código que se prueba.
 */
const enCentro = (instante: Date | string) =>
  `${new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(instante))} (hora del Centro)`;

type Pago = { vence_en: Date; recordatorio_en: Date | null; estado: string };
type Pedido = { estado: string; cancelado_origen: string | null; motivo_cancelacion: string | null };
type Aviso = {
  tipo: string;
  clave_idem: string;
  datos: Record<string, unknown>;
  descartado_en: Date | null;
  enviado_en: Date | null;
};

const pagoDe = async (id: string) =>
  (await consultaPg<Pago>("select vence_en, recordatorio_en, estado from public.pagos where id = $1", [id]))[0];
const pedidoDe = async (id: string) =>
  (
    await consultaPg<Pedido>(
      "select estado, cancelado_origen, motivo_cancelacion from public.pedidos where id = $1",
      [id],
    )
  )[0];
const avisosDe = (pedidoId: string, tipos: string[]) =>
  consultaPg<Aviso>(
    `select tipo, clave_idem, datos, descartado_en, enviado_en
       from public.avisos where pedido_id = $1 and tipo = any($2::text[]) order by id`,
    [pedidoId, tipos],
  );

/** El proceso automático, como lo llama el cron de Vercel. */
async function procesoAutomatico(page: Page) {
  const r = await page.request.get("/api/cron/liberar-reservas", {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    timeout: 60_000,
  });
  expect(r.status(), await r.text()).toBe(200);
  expect(await r.json()).toMatchObject({ ok: true });
}

test.describe("E2E · plazos de la transferencia con la tienda encendida (B3 T15)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  const pagos: string[] = [];
  let auxiliar: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    auxiliar = await crearAdmin("auxiliar");
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidos = await consultaPg<{ archivo_url: string }>(
      "select archivo_url from public.comprobantes where pago_id = any($1::uuid[]) and archivo_url is not null",
      [pagos],
    );
    await borrarSubidasDePrueba(subidos.map((c) => c.archivo_url));
    await limpiarTodo();
  });

  test("recordatorio de 24 h, rechazo visto, vencimiento a las 48 h y pago tardío", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });

    const v = await crearVariante({ precio: 480, stock: 5 });
    const r = await admin().rpc("crear_pedido", {
      payload: { ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]), acepta_terminos: true },
    });
    expect(r.error).toBeNull();
    const { numero, token } = r.data as { numero: string; token: string };
    const [p] = await consultaPg<{ id: string; pago_id: string }>(
      `select p.id, g.id as pago_id from public.pedidos p join public.pagos g on g.pedido_id = p.id
        where p.numero = $1`,
      [numero],
    );
    pagos.push(p.pago_id);
    const loQueSigue = page.getByRole("region", { name: "Lo que sigue" });

    await test.step("1. «Mi pedido» por enlace muestra la fecha límite en hora del Centro", async () => {
      const { vence_en } = await pagoDe(p.pago_id);
      await page.goto(`/p/${token}`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${numero}$`));
      await expect(loQueSigue.getByRole("heading", { name: "Completa tu transferencia" })).toBeVisible();
      await expect(loQueSigue).toContainText(`y sube tu comprobante antes del ${enCentro(vence_en)}.`);
    });

    await test.step("2. A 23 h del plazo, el proceso encola el recordatorio de 24 h (sin enviarlo)", async () => {
      await consultaPg(
        "update public.pagos set vence_en = now() + interval '23 hours', recordatorio_en = null where id = $1",
        [p.pago_id],
      );
      await procesoAutomatico(page);
      const [{ clave }] = await consultaPg<{ clave: string }>(
        "select 'rec:' || id || ':' || extract(epoch from vence_en)::bigint as clave from public.pagos where id = $1",
        [p.pago_id],
      );
      const avisos = await avisosDe(p.id, ["recordatorio_pago"]);
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ clave_idem: clave, descartado_en: null, enviado_en: null });
      expect((await pagoDe(p.pago_id)).recordatorio_en).not.toBeNull();
      expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    });

    await test.step("3. La auxiliar rechaza el comprobante y la clienta ve el motivo, el plazo nuevo y sus intentos", async () => {
      await page.reload();
      await page
        .locator('input[type="file"][aria-label="Subir comprobante"]')
        .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
      await expect(page.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({
        timeout: 30_000,
      });
      const ronda = await rondaDe(p.pago_id);
      expect(ronda).toHaveLength(1);

      const rech = await auxiliar.sb.rpc("rechazar_revision", {
        p_pago_id: p.pago_id,
        p_comprobante_ids: ronda,
        p_motivo: "La imagen no se lee bien",
      });
      expect(rech.error, rech.error?.message).toBeNull();
      expect(rech.data).toMatchObject({ ok: true, intentos_restantes: 2 });
      const { vence_en } = await pagoDe(p.pago_id);
      expect(vence_en.getTime()).toBeGreaterThan(Date.now() + 47 * 3_600_000);

      await page.reload();
      await expect(loQueSigue).toContainText(
        `No pudimos aceptar tu comprobante: La imagen no se lee bien. Sube otro antes del ${enCentro(vence_en)}. Te quedan 2 intentos.`,
      );
      await expect(loQueSigue.getByRole("button", { name: "Subir comprobante" })).toBeVisible();
    });

    // B7-ter T1 (D-c; T&C 4.2): su recordatorio se encoló y no salió (la bandeja está en pausa), así que
    // al vencer el plazo se recorre 24 horas con un recordatorio nuevo, hasta dos veces; a la tercera se cancela.
    await test.step("4a. Vencido el plazo sin que saliera su recordatorio, se recorre 24 h, dos veces", async () => {
      for (const vuelta of [1, 2]) {
        await consultaPg("update public.pagos set vence_en = now() - interval '1 minute' where id = $1", [p.pago_id]);
        // pg_cron también corre el proceso: si lo tomó primero, la siguiente vuelta ya lo ve recorrido.
        await expect(async () => {
          await procesoAutomatico(page);
          expect((await pagoDe(p.pago_id)).vence_en.getTime()).toBeGreaterThan(Date.now() + 23 * 3_600_000);
        }).toPass({ timeout: 60_000 });
        expect((await pedidoDe(p.id)).estado, `vuelta ${vuelta}`).toBe("pendiente_pago");
        const recorridos = await consultaPg<{ n: number }>(
          `select count(*)::int as n from public.procesos_incidencias
            where pedido_id = $1 and error = 'RECORDATORIO_NO_ENTREGADO:recordatorio_pago:' || $2`,
          [p.id, p.pago_id],
        );
        expect(recorridos[0].n, `vuelta ${vuelta}`).toBe(vuelta);
        // La clave como la arma la base (el epoch redondeado, igual que en el paso 2).
        const [{ clave }] = await consultaPg<{ clave: string }>(
          "select 'rec:' || id || ':' || extract(epoch from vence_en)::bigint as clave from public.pagos where id = $1",
          [p.pago_id],
        );
        const recordatorios = await avisosDe(p.id, ["recordatorio_pago"]);
        expect(recordatorios.map((a) => a.clave_idem), "un recordatorio nuevo para el plazo recorrido").toContain(clave);
      }
    });

    await test.step("4. Vencido el plazo por tercera vez, el proceso cancela por plazo, libera la reserva y avisa", async () => {
      expect((await inventarioDe(v.varianteId)).stock_reservado).toBe(1);
      await consultaPg("update public.pagos set vence_en = now() - interval '1 minute' where id = $1", [p.pago_id]);
      // pg_cron también corre el proceso: si tomó el pedido primero, la siguiente vuelta ya lo ve cancelado.
      await expect(async () => {
        await procesoAutomatico(page);
        expect((await pedidoDe(p.id)).estado).toBe("cancelado");
      }).toPass({ timeout: 60_000 });

      expect(await pedidoDe(p.id)).toEqual({
        estado: "cancelado",
        cancelado_origen: "plazo",
        // Revisión de B7-ter T1: el plazo se recorrió, ya no fueron 48 h.
        motivo_cancelacion: "Venció el plazo para subir el comprobante (se recorrió porque su recordatorio no salió)",
      });
      expect((await inventarioDe(v.varianteId)).stock_reservado).toBe(0);
      const avisos = await avisosDe(p.id, ["cancelado_plazo"]);
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ clave_idem: `cancel_plazo:${p.id}`, descartado_en: null });
      expect(avisos[0].datos).toEqual({ tardio_hasta: expect.any(String), rondas_rechazadas: 1, subio: true });
      const tardioHasta = avisos[0].datos.tardio_hasta as string;

      await page.reload();
      await expect(loQueSigue.getByText("Tu pedido está cancelado.", { exact: true })).toBeVisible();
      await expect(loQueSigue.getByRole("heading", { name: "¿Ya habías transferido?" })).toBeVisible();
      await expect(loQueSigue).toContainText(`sube tu comprobante antes del ${enCentro(tardioHasta)}:`);
    });

    await test.step("5. El comprobante tardío entra en revisión y sale en «Pagos tardíos»", async () => {
      await page
        .locator('input[type="file"][aria-label="Subir comprobante"]')
        .setInputFiles({ name: "comprobante-tardio.png", mimeType: "image/png", buffer: PNG_1X1 });
      await expect(page.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({
        timeout: 30_000,
      });

      const filas = await consultaPg<{ ronda: number; estado_revision: string; origen: string }>(
        "select ronda, estado_revision, origen from public.comprobantes where pago_id = $1 order by ronda, subido_en",
        [p.pago_id],
      );
      // Las dos las subió la clienta desde su enlace, no el panel.
      expect(filas.map((c) => [c.ronda, c.estado_revision, c.origen])).toEqual([
        [1, "rechazado", "enlace"],
        [2, "en_revision", "enlace"],
      ]);
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");

      const avisos = await avisosDe(p.id, ["comprobante_tardio_recibido", "tienda_pago_tardio"]);
      expect(avisos.map((a) => [a.tipo, a.clave_idem, a.descartado_en])).toEqual([
        ["comprobante_tardio_recibido", `tardio:${p.pago_id}:2`, null],
        ["tienda_pago_tardio", `tienda_comp:${p.pago_id}:2`, null],
      ]);

      // La vista es del personal (security_invoker y es_personal): se lee como la auxiliar.
      const { data, error } = await auxiliar.sb
        .from("v_pagos_tardios")
        .select("pago_id, pedido_id, ronda, rondas_rechazadas, fuera_de_ventana")
        .eq("pago_id", p.pago_id);
      expect(error).toBeNull();
      expect(data).toEqual([
        { pago_id: p.pago_id, pedido_id: p.id, ronda: 2, rondas_rechazadas: 1, fuera_de_ventana: false },
      ]);
    });
  });
});

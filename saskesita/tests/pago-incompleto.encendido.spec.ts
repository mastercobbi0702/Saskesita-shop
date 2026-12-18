/**
 * B3-bis T23 · El pago incompleto de punta a punta, con la tienda encendida:
 *  1. compra por transferencia;
 *  2. la clienta sube un comprobante;
 *  3. en el panel, «El monto no coincide»: faltan $100;
 *  4. «Mi pedido» dice «Recibimos $X; faltan $100», «Transfiere $100», los datos
 *     bancarios van por $100 y el resumen cuadra; el aviso del rechazo lleva el faltante;
 *  5. la clienta sube el comprobante del resto;
 *  6. el panel lo rechaza por otro motivo («no se lee»): «Mi pedido» sigue pidiendo $100;
 *  7. la clienta sube otro;
 *  8. el panel muestra «Se esperan $100 (el resto…)» y lo aprueba;
 *  9. el pedido queda pagado y «Mi pedido» lo dice.
 * B4 T14 · lo recibido de un pago incompleto se devuelve al cancelar (T&C 8.3):
 *  1. pago incompleto (faltan $100);
 *  2. la clienta cancela en «Mi pedido» con el código del correo;
 *  3. «Mi pedido» le dice cuánto le devolvemos y la deja elegir;
 *  4. el panel lo muestra en «Reembolsos y créditos», esperando su elección.
 * B4 T14 (revisión) · vence el plazo con un pago incompleto (T&C 4.7 y 8.3):
 *  1. pago incompleto (faltan $100);
 *  2. vence el plazo y la tienda web cancela;
 *  3. «Mi pedido» ofrece lo recibido, avisa que elegir cierra la reactivación y
 *     todavía la deja subir el resto.
 * La bandeja de avisos queda en pausa (encenderTienda): no se manda ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/pago-incompleto.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { anonimo } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import {
  aprobarEnTarjeta,
  ESTADO_SESION,
  HAY_SESION_ADMIN,
  PNG_1X1,
  rechazarEnTarjeta,
  tarjetaDe,
} from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg, rpcServidor, vencerPago } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión, por su enlace privado.
test.use({ storageState: ESTADO_SESION });

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
/** La fecha como la pinta la tienda web (`fechaHoraCentro`). */
const enCentro = (instante: Date | string) =>
  `${new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(instante))} (hora del Centro)`;

const FALTA = 100;
const NO_SE_LEE = "La imagen no se lee.";

const pagoDe = async (id: string) =>
  (
    await consultaPg<{ vence_en: Date; estado: string; monto: string; monto_recibido: string | null }>(
      "select vence_en, estado, monto, monto_recibido from public.pagos where id = $1",
      [id],
    )
  )[0];

/** Sube un comprobante desde «Mi pedido» y espera a que la tienda web lo reciba. */
async function subir(clienta: Page, nombre: string) {
  await clienta
    .locator('input[type="file"][aria-label="Subir comprobante"]')
    .setInputFiles({ name: nombre, mimeType: "image/png", buffer: PNG_1X1 });
  await expect(clienta.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({
    timeout: 30_000,
  });
}

/** Cifra de un renglón del resumen de «Mi pedido» (`<dt>` → `<dd>`). */
async function cifra(resumen: Locator, rotulo: string): Promise<number> {
  const dt = resumen.page().locator("dt", { hasText: new RegExp(`^${rotulo}$`) });
  const dd = resumen.locator("div").filter({ has: dt }).locator("dd");
  if ((await dd.count()) === 0) return 0;
  return Number((await dd.first().innerText()).replace(/[$,]/g, ""));
}

/** «Rechazar» → chip «El monto no coincide» → «Cuánto falta»; reintenta si el clic cae antes de hidratar. */
async function rechazarPorMontoIncompleto(tarjeta: Locator, falta: number) {
  await expect(async () => {
    if ((await tarjeta.count()) > 0) {
      const confirmar = tarjeta.getByRole("button", { name: "Confirmar rechazo" });
      if (await confirmar.isVisible()) {
        await tarjeta.getByRole("button", { name: "El monto no coincide" }).click({ timeout: 2_000 });
        await tarjeta.getByLabel("Cuánto falta").fill(String(falta));
        await confirmar.click({ timeout: 2_000 });
      } else {
        await tarjeta.getByRole("button", { name: "✕ Rechazar" }).click({ timeout: 2_000 });
      }
    }
    await expect(tarjeta).toHaveCount(0, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

test.describe("E2E · el pago incompleto de punta a punta (B3-bis T23)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  const pagos: string[] = [];
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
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

  test("faltan $100, otro rechazo y el resto aprobado: todos piden lo mismo", async ({ page, browser }) => {
    test.setTimeout(240_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ipDePrueba() } });
    const clienta = await contexto.newPage();
    const loQueSigue = clienta.getByRole("region", { name: "Lo que sigue" });
    const resumen = clienta.locator("section").filter({ has: clienta.getByRole("heading", { name: "Resumen" }) });

    // 1. Compra por transferencia.
    const v = await crearVariante({ precio: 480, stock: 5 });
    const r = await anonimo().rpc("crear_pedido", {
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
    const monto = Number((await pagoDe(p.pago_id)).monto);
    const llego = monto - FALTA;
    const tarjeta = tarjetaDe(page, numero);
    const panel = `/panel/validacion-pagos?pedido=${p.id}`;

    await test.step("2. La clienta sube un comprobante", async () => {
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${numero}$`));
      await subir(clienta, "comprobante.png");
    });

    await test.step("3. En el panel, «El monto no coincide»: faltan $100", async () => {
      await page.goto(panel);
      await expect(tarjeta).toContainText(`${mxn(monto)} esperado`);
      await rechazarPorMontoIncompleto(tarjeta, FALTA);
    });

    await test.step("4. «Mi pedido» pide solo $100 y el resumen cuadra; el aviso lleva el faltante", async () => {
      const { vence_en } = await pagoDe(p.pago_id);
      await clienta.reload();
      await expect(loQueSigue).toContainText(
        `Recibimos ${mxn(llego)}; faltan ${mxn(FALTA)}. Sube el comprobante del resto antes del ${enCentro(vence_en)}. Te quedan 3 intentos.`,
      );
      await expect(loQueSigue).toContainText(`Transfiere ${mxn(FALTA)}`);
      const filaMonto = loQueSigue.locator("dl div").filter({ has: clienta.locator("dt", { hasText: "Monto" }) });
      await expect(filaMonto.locator("dd")).toContainText(mxn(FALTA));
      await expect(loQueSigue).not.toContainText(mxn(monto));

      expect(await cifra(resumen, "Recibido, por confirmar")).toBe(llego);
      expect(await cifra(resumen, "Por pagar ahora")).toBe(FALTA);
      const total = await cifra(resumen, "Total");
      expect(total).toBe(monto);
      expect((await cifra(resumen, "Pagado")) + llego + FALTA).toBe(total);

      const avisos = await consultaPg<{ datos: Record<string, unknown> }>(
        "select datos from public.avisos where pedido_id = $1 and tipo = 'comprobante_rechazado' order by id",
        [p.id],
      );
      expect(avisos).toHaveLength(1);
      expect(Number(avisos[0].datos.faltante)).toBe(FALTA);
    });

    await test.step("5. La clienta sube el comprobante del resto", async () => {
      await subir(clienta, "comprobante-resto.png");
    });

    await test.step("6. El panel lo rechaza por otro motivo: «Mi pedido» sigue pidiendo $100", async () => {
      await page.goto(panel);
      await expect(tarjeta).toContainText(`Se esperan ${mxn(FALTA)} (el resto; ya llegaron ${mxn(llego)} en la ronda 1)`);
      await rechazarEnTarjeta(tarjeta, NO_SE_LEE);

      const { vence_en } = await pagoDe(p.pago_id);
      await clienta.reload();
      await expect(loQueSigue).toContainText(
        `No pudimos aceptar tu comprobante: ${NO_SE_LEE} Recibimos ${mxn(llego)}; faltan ${mxn(FALTA)}. Sube el comprobante del resto antes del ${enCentro(vence_en)}. Te quedan 2 intentos.`,
      );
      await expect(loQueSigue).toContainText(`Transfiere ${mxn(FALTA)}`);
      await expect(loQueSigue).not.toContainText(mxn(monto));
      expect(await cifra(resumen, "Por pagar ahora")).toBe(FALTA);
    });

    await test.step("7. La clienta sube otro", async () => {
      await subir(clienta, "comprobante-resto-2.png");
    });

    await test.step("8. El panel espera el resto («Se esperan $100…») y lo aprueba", async () => {
      await page.goto(panel);
      await expect(tarjeta).toContainText(`Se esperan ${mxn(FALTA)} (el resto; ya llegaron ${mxn(llego)} en la ronda 1)`);
      await expect(tarjeta).toContainText(`Faltaban ${mxn(FALTA)}`);
      await aprobarEnTarjeta(tarjeta);
      const pg = await pagoDe(p.pago_id);
      expect(pg.estado).toBe("aprobado");
      expect(Number(pg.monto_recibido)).toBe(monto);
    });

    await test.step("9. El pedido queda pagado y «Mi pedido» lo dice", async () => {
      const [{ estado }] = await consultaPg<{ estado: string }>("select estado from public.pedidos where id = $1", [
        p.id,
      ]);
      expect(estado).toBe("pagado");
      await clienta.reload();
      await expect(loQueSigue).toContainText("Verificamos tu pago. Pronto preparamos tu pedido.");
      await expect(loQueSigue).not.toContainText("faltan");
    });

    await contexto.close();
  });

  test("B4 T14: cancela con un pago incompleto y «Mi pedido» le devuelve lo que llegó", async ({ page, browser }) => {
    test.setTimeout(240_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ipDePrueba() } });
    const clienta = await contexto.newPage();
    const principal = clienta.getByRole("main");

    const v = await crearVariante({ precio: 400, stock: 5 });
    const r = await anonimo().rpc("crear_pedido", {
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
    const llego = Number((await pagoDe(p.pago_id)).monto) - FALTA;
    const tarjeta = tarjetaDe(page, numero);

    await test.step("1. Pago incompleto: faltan $100", async () => {
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${numero}$`));
      await subir(clienta, "comprobante.png");
      await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
      await rechazarPorMontoIncompleto(tarjeta, FALTA);
    });

    await test.step("2. La clienta cancela en «Mi pedido» con el código del correo", async () => {
      await clienta.reload();
      await principal.getByRole("button", { name: "Cancelar mi compra" }).click();
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
      // La acción emite el código en after(); luego se pide uno fresco en claro (como mi-pedido.dinero).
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
      await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
      await expect(principal.locator('[aria-current="step"]')).toContainText("Cancelado", { timeout: 15_000 });
    });

    await test.step("3. «Mi pedido» le dice cuánto le devolvemos y la deja elegir", async () => {
      await clienta.reload();
      await expect(principal).toContainText(`Tienes ${mxn(llego)} a tu favor por tu cancelación`);
      await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda" })).toBeVisible();
      const comps = await consultaPg<{ causa: string; estado: string; monto_de_pago: string }>(
        "select causa, estado, monto_de_pago from public.compensaciones where pedido_id = $1",
        [p.id],
      );
      expect(comps.map((c) => ({ ...c, monto_de_pago: Number(c.monto_de_pago) }))).toEqual([
        { causa: "revocacion", estado: "esperando_eleccion", monto_de_pago: llego },
      ]);
    });

    await test.step("4. El panel lo muestra en «Reembolsos y créditos», esperando su elección", async () => {
      await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
      const fila = page.getByRole("article", { name: `Pedido #${numero}` });
      await expect(fila).toContainText("La clienta canceló o devolvió");
      await expect(fila).toContainText(mxn(llego));
    });

    await contexto.close();
  });

  test("B4 T14: vence el plazo con un pago incompleto y «Mi pedido» ofrece lo recibido antes de elegir", async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await browser.newContext({ extraHTTPHeaders: { "x-real-ip": ipDePrueba() } });
    const clienta = await contexto.newPage();
    const principal = clienta.getByRole("main");

    const v = await crearVariante({ precio: 400, stock: 5 });
    const r = await anonimo().rpc("crear_pedido", {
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
    const llego = Number((await pagoDe(p.pago_id)).monto) - FALTA;

    await test.step("1. Pago incompleto: faltan $100", async () => {
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${numero}$`));
      await subir(clienta, "comprobante.png");
      await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
      await rechazarPorMontoIncompleto(tarjetaDe(page, numero), FALTA);
    });

    await test.step("2. Vence el plazo y la tienda web cancela", async () => {
      await vencerPago(p.pago_id, 1);
      await expect
        .poll(async () => {
          await rpcServidor("liberar_reservas_vencidas", {});
          return (await consultaPg<{ estado: string }>("select estado::text from public.pedidos where id = $1", [p.id]))[0]
            .estado;
        })
        .toBe("cancelado");
    });

    await test.step("3. «Mi pedido» ofrece lo recibido y avisa que elegir cierra la reactivación", async () => {
      await clienta.reload();
      await expect(principal).toContainText(`Tienes ${mxn(llego)} a tu favor por lo que recibimos de tu pago incompleto`);
      await expect(principal).toContainText(
        "Si todavía quieres tu pedido, no elijas: si eliges, ese dinero ya no cuenta para reactivarlo y tendrías que transferirnos el total.",
      );
      await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
      await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda" })).toBeVisible();
      // Todavía puede subir el resto para reactivar (T&C 4.7).
      await expect(principal).toContainText("si las piezas siguen disponibles, reactivamos tu pedido");
      const comps = await consultaPg<{ causa: string; estado: string; monto_de_pago: string }>(
        "select causa, estado, monto_de_pago from public.compensaciones where pedido_id = $1",
        [p.id],
      );
      expect(comps.map((c) => ({ ...c, monto_de_pago: Number(c.monto_de_pago) }))).toEqual([
        { causa: "pago_incompleto", estado: "esperando_eleccion", monto_de_pago: llego },
      ]);
    });

    await contexto.close();
  });
});

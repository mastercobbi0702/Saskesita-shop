/**
 * B4 T9 · C/H5 (T&C 9.4, LFPC 92 y 92 Ter, D8) de punta a punta, con la tienda encendida:
 *  1. pedido pagado y entregado; en `/panel/pedidos/<id>`, «Registrar bonificación» con el
 *     supuesto «Entrega tardía»: el monto llega prellenado con el 20 % de lo pagado;
 *  2. con el 10 % sale el mensaje del rango y no se registra nada;
 *  3. con el 20 %, fecha en que la pidió y nota: la tarjeta «Bonificación $… · esperando su
 *     elección» en «Compensaciones»;
 *  4. en la base, la compensación «bonificacion» con su supuesto y el aviso compensacion_ofrecida
 *     vivo con `datos.supuesto`;
 *  5. «Mi pedido» dice «Tienes $… a tu favor por una bonificación».
 * La bandeja de avisos queda en pausa (encenderTienda): no se manda ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/bonificacion.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { admin, crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión (`nuevoContexto`), por su enlace privado.
test.use({ storageState: ESTADO_SESION });

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
const NOTA = "Llegó 10 días después de lo prometido; la pidió por WhatsApp";
const RANGO = "La bonificación debe ser de al menos el 20 % de lo pagado y no más de lo pagado.";

/** Ayer, como valor de un datetime-local (el reloj del contenedor de la BD puede ir atrás). */
function ayerLocal(): string {
  const d = new Date(Date.now() - 86_400_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T10:30`;
}

/** Envía el formulario con ese monto y confirma en el diálogo del panel. */
async function registrar(page: Page, form: Locator, monto: string) {
  await form.getByLabel("Monto de la bonificación").fill(monto);
  await form.getByRole("button", { name: "Registrar bonificación" }).click();
  const dialogo = page.locator("dialog[data-confirmacion][open]");
  await expect(dialogo).toContainText(`Se registra una bonificación de ${mxn(Number(monto))}`);
  await expect(dialogo).toContainText("No se descuenta de lo que se le devuelve.");
  await dialogo.locator("[data-confirmar]").click();
}

test.describe("E2E · bonificación aparte desde el detalle del pedido (B4 T9, C/H5)", () => {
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
    await limpiarTodo();
  });

  test("20 % prellenado, rango, tarjeta, base, aviso, «Mi pedido» y el mismo reclamo otra vez", async ({ page, browser }) => {
    test.setTimeout(240_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();

    // Pedido de una pieza de $250, pagado y entregado.
    const v = await crearVariante({ precio: 250, stock: 5 });
    const r = await admin().rpc("crear_pedido", {
      payload: { ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]), acepta_terminos: true },
    });
    expect(r.error).toBeNull();
    const { numero, token } = r.data as { numero: string; token: string };
    const [p] = await consultaPg<{ id: string; pago_id: string }>(
      `select p.id, g.id as pago_id from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.numero = $1`,
      [numero],
    );
    await aprobarPorRpc(jefa, { id: p.id, numero, pagoId: p.pago_id, respuesta: {} });
    // La compra fue antes que el reclamo de ayer (B7-ter T1, D-a): un mes antes del envío.
    await consultaPg(
      "update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-B4T9', creado_en = now() - interval '30 days' where id = $1",
      [p.id],
    );
    await consultaPg(
      "update public.pedidos set estado = 'entregado', entregado_en = now() - interval '1 hour' where id = $1",
      [p.id],
    );
    // Lo pagado (R + S de _bolsa): la base de la bonificación.
    const [{ pagado }] = await consultaPg<{ pagado: number }>(
      `select (coalesce(sum(coalesce(g.monto_recibido, g.monto)) filter (where g.estado = 'aprobado'), 0)
               + max(p.saldo_aplicado))::float8 as pagado
         from public.pedidos p left join public.pagos g on g.pedido_id = p.id where p.id = $1`,
      [p.id],
    );
    expect(pagado).toBeGreaterThan(250);
    const veinte = Math.round(pagado * 20) / 100;
    const diez = Math.round(pagado * 10) / 100;
    const bonificaciones = async () =>
      consultaPg<{ id: string; monto_de_pago: number; monto_de_saldo: number; estado: string; supuesto: string }>(
        `select id, monto_de_pago::float8 as monto_de_pago, monto_de_saldo::float8 as monto_de_saldo, estado,
                bonificacion_supuesto as supuesto
           from public.compensaciones where pedido_id = $1 and causa = 'bonificacion'`,
        [p.id],
      );

    await page.goto(`/panel/pedidos/${p.id}`);
    await page.waitForLoadState("networkidle");
    const seccion = page.locator("section#bonificacion");
    await seccion.locator("summary", { hasText: "Registrar bonificación" }).click();
    const form = seccion.locator("form");

    await test.step("1. Supuesto «Entrega tardía» y el 20 % de lo pagado ya prellenado", async () => {
      await form.getByLabel("Supuesto").selectOption({ label: "Entrega tardía" });
      await expect(form.getByLabel("Monto de la bonificación")).toHaveValue(veinte.toFixed(2));
      await expect(form).toContainText(`De ${mxn(veinte)} (el 20 %) a ${mxn(pagado)} (lo pagado).`);
      await form.getByLabel("Fecha y hora en que la pidió").fill(ayerLocal());
      await form.getByLabel("Nota: qué pasó y cómo la pidió").fill(NOTA);
    });

    await test.step("2. Con el 10 % sale el mensaje del rango y no se registra nada", async () => {
      await registrar(page, form, diez.toFixed(2));
      await expect(form.getByRole("alert")).toContainText(RANGO);
      expect(await bonificaciones()).toEqual([]);
    });

    await test.step("3. Con el 20 %: la tarjeta «Bonificación $… · esperando su elección»", async () => {
      await registrar(page, form, veinte.toFixed(2));
      const compensaciones = page.locator("section").filter({
        has: page.getByRole("heading", { name: "Compensaciones", exact: true }),
      });
      await expect(compensaciones).toContainText(
        `Bonificación ${mxn(veinte)} · esperando su elección · Entrega tardía`,
      );
      // B4-bis T17 (n.º 6): tras la recarga el panel dice lo que se hizo, sin `?supuesto=…#bonificacion`.
      // (Mientras React mete lo que llega por streaming, el aviso puede estar dos veces; el vacío no cuenta.)
      await expect(
        page.locator("[data-aviso-recarga]", { hasText: `Se registró una bonificación de ${mxn(veinte)} en el pedido` }),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/panel/pedidos/${p.id}$`));
    });

    await test.step("4. En la base: compensación aparte y aviso vivo con el supuesto", async () => {
      const [b] = await bonificaciones();
      expect(b).toMatchObject({
        monto_de_pago: veinte,
        monto_de_saldo: 0,
        estado: "esperando_eleccion",
        supuesto: "entrega_tardia",
      });
      const avisos = await consultaPg<{ datos: Record<string, unknown>; descartado_en: Date | null }>(
        "select datos, descartado_en from public.avisos where pedido_id = $1 and tipo = 'compensacion_ofrecida'",
        [p.id],
      );
      expect(avisos).toHaveLength(1);
      expect(avisos[0].descartado_en).toBeNull();
      expect(avisos[0].datos).toMatchObject({ compensacion_id: b.id, supuesto: "entrega_tardia" });
    });

    await test.step("5. «Mi pedido»: «Tienes $… a tu favor por una bonificación»", async () => {
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${numero}$`));
      const principal = clienta.getByRole("main");
      await expect(principal).toContainText(`Tienes ${mxn(veinte)} a tu favor por una bonificación`);
      await expect(principal).toContainText("Transferencia a mi cuenta bancaria");
    });

    // B4-bis T16 (n.º 5): el mismo reclamo (supuesto, fecha y hora) no registra otra; el panel dice cuál había.
    await test.step("6. El mismo reclamo otra vez: «Ya estaba registrada una bonificación de $…», sin otra", async () => {
      await page.goto(`/panel/pedidos/${p.id}`);
      await page.waitForLoadState("networkidle");
      await seccion.locator("summary", { hasText: "Registrar bonificación" }).click();
      await form.getByLabel("Supuesto").selectOption({ label: "Entrega tardía" });
      await form.getByLabel("Fecha y hora en que la pidió").fill(ayerLocal());
      await form.getByLabel("Nota: qué pasó y cómo la pidió").fill(NOTA);
      await registrar(page, form, (veinte + 1).toFixed(2));
      await expect(form.getByRole("alert")).toContainText(`Ya estaba registrada una bonificación de ${mxn(veinte)}`);
      expect((await bonificaciones()).map((b) => b.monto_de_pago)).toEqual([veinte]);
    });

    await contexto.close();
  });
});

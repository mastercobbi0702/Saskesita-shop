/**
 * B4-bis T19 · La postventa que solo se probaba a medias, con la tienda encendida y los correos que
 * salen de verdad (inventario «Postventa y dinero»):
 *  1. F3/9 · la clienta cancela su compra pagada en «Mi pedido» con el código que le llega por
 *     correo: «Cancelaste tu compra» le dice cuánto se le devuelve y cómo elegir, y a la tienda le
 *     llega «La clienta canceló».
 *  2. F5/8 y F5/13 · el reembolso de punta a punta: la clienta elige el reembolso con su CLABE
 *     («Registramos tu reembolso»; a la tienda, «Reembolso por transferir»), el panel lo marca
 *     transferido («Te devolvimos tu dinero»), el banco lo rechaza y el panel lo reabre («Tu banco
 *     rechazó la transferencia»; se borra la CLABE) y la clienta pasa a saldo a favor («Tienes saldo
 *     a favor»).
 *  3. F6/9 y F6/11 · la devolución rechazada: la clienta pide devolver («Recibimos tu solicitud de
 *     devolución»; a la tienda, «La clienta quiere devolver piezas»), el panel pulsa «Rechazar»
 *     («No pudimos aceptar tu devolución») y «Mi pedido» dice por qué.
 *  4. F5/3 · la clienta con cuenta, con su sesión iniciada, elige saldo a favor sin código: se emite
 *     al momento («Tienes saldo a favor») y lo ve en «Mis preventas y saldo».
 * B5 T13 (8 y 9): las cifras y las fechas de los correos se comparan con lo esperado, calculado aparte
 * (no con lo que guardó la base); cada correo sale una sola vez; FX-01/12 (lo que ve la clienta en «Mi
 * pedido» antes y después de que la tienda le transfiere el reembolso) y F5/3, por pantalla. La spec se
 * salta si `RESEND_API_KEY` no viene vacía en la orden: así nunca manda correos reales.
 * La bandeja de avisos queda en pausa (encenderTienda) salvo mientras corre cada caso: entonces los
 * avisos salen al Mailpit de la pila (playwright.config.ts pone CORREO_PRUEBA_MAILPIT con
 * PRUEBA_ENCENDIDO=1 y sin clave de Resend) y los de la tienda van a un correo de prueba.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/postventa-correos.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { formatearInstante } from "../src/lib/fechas";
import { fechaDia } from "../src/lib/plazos/formato";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda, PROVEEDOR_PRUEBA } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { borrarCorreosPara, codigoDelCorreo, correosPara, esperarCorreo } from "./helpers/mailpit";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { CLABE_PRUEBA } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión, por su enlace privado.
test.use({ storageState: ESTADO_SESION });

const ACEPTA = { acepta_terminos: true, acepta_privacidad: true };
/** Los avisos «para la tienda» van aquí mientras la bandeja está abierta (`avisos.correos_tienda`). */
const TIENDA = `${MARCA}-tienda@saskesita.test`;
const PROFECO =
  "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";
const BONIFICACION =
  "Además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero " +
  "(artículos 92 y 92 Ter de la Ley Federal de Protección al Consumidor).";

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
/** Un instante como lo escriben los correos (`fecha` de las plantillas): «19 de diciembre de 2026». */
const fecha = (instante: Date | string) =>
  formatearInstante(new Date(instante).toISOString(), { day: "numeric", month: "long", year: "numeric" });

/**
 * Abre la bandeja: lo que esta corrida dejó esperando se descarta (así solo sale lo del paso que se
 * prueba) y los avisos de la tienda van a TIENDA.
 */
async function abrirBandeja(): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_t19'
      where enviado_en is null and descartado_en is null
        and pedido_id in (select id from public.pedidos where email like $1)`,
    [`${MARCA}%`],
  );
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', false, 'correos_tienda', jsonb_build_array($1::text))
      where clave = 'avisos'`,
    [TIENDA],
  );
}

async function cerrarBandeja(): Promise<void> {
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', true, 'correos_tienda', '[]'::jsonb)
      where clave = 'avisos'`,
  );
}

/** Los avisos de ese tipo que el trabajador ya marcó enviados. */
const enviados = async (pedidoId: string, tipo: string) =>
  (
    await consultaPg<{ n: number }>(
      "select count(*)::int n from public.avisos where pedido_id = $1 and tipo = $2 and enviado_en is not null",
      [pedidoId, tipo],
    )
  )[0].n;

/** Cuántos correos de `para` llevan ese asunto (para comprobar que no salió dos veces). */
const cuantos = async (para: string, asunto: string) =>
  (await correosPara(para)).filter((c) => c.Subject === asunto).length;

/** Abre «Mi pedido» por el enlace privado, en un contexto sin sesión y con su propia IP. */
async function abrirMiPedido(page: Page, p: { numero: string; token: string }) {
  await page.goto(`/p/${p.token}`);
  await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
  await page.waitForLoadState("networkidle");
  return page.getByRole("main");
}

const tarjetaDe = (page: Page, numero: string) => page.getByRole("article", { name: `Pedido #${numero}` });

test.describe("E2E · los correos de la postventa con la tienda encendida (B4-bis T19)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
  // B5 T13 (8): nunca correos reales. Sin `RESEND_API_KEY=` (vacía) en la orden, el servidor de prueba
  // tomaría la clave del .env.local y la bandeja abierta mandaría correos de verdad.
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
    await borrarCorreosPara(TIENDA);
  });

  /** Una pieza de $`precio` por transferencia, ya pagada; con `clienta`, a su cuenta. */
  async function pedidoPagado(precio: number, clienta?: UsuarioPrueba): Promise<PedidoCreado & { token: string; email: string }> {
    const v = await crearVariante({ precio, stock: 3 });
    const items = [{ variante_id: v.varianteId, cantidad: 1 }];
    const p = clienta
      ? await pedir(items, { email: clienta.email, sb: admin(), extra: { ...ACEPTA, auth_uid: clienta.userId } })
      : await pedir(items, { extra: ACEPTA });
    await aprobarPorRpc(jefa, p);
    const [{ email }] = await consultaPg<{ email: string }>("select email from public.pedidos where id = $1", [p.id]);
    return { ...p, token: p.respuesta.token as string, email };
  }

  test("F3/9 · cancela su compra pagada: «Cancelaste tu compra» a la clienta y «La clienta canceló» a la tienda", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const p = await pedidoPagado(390);
    const [{ total }] = await consultaPg<{ total: number }>("select total::float8 as total from public.pedidos where id = $1", [
      p.id,
    ]);
    await borrarCorreosPara(p.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    await abrirBandeja();
    try {
      const clienta = await contexto.newPage();
      const principal = await abrirMiPedido(clienta, p);

      await test.step("1. «Cancelar mi compra» con el código que le llega por correo", async () => {
        await principal.getByRole("button", { name: "Cancelar mi compra" }).click();
        await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
        const codigo = await codigoDelCorreo(p.email, `Tu código para cancelar o devolver tu compra ${p.numero}`);
        await principal.getByLabel("Código de 6 dígitos").fill(codigo);
        await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
        await expect(principal.locator('[aria-current="step"]')).toContainText("Cancelado", { timeout: 15_000 });
      });

      await test.step("2. «Cancelaste tu compra» le dice cuánto se le devuelve y cómo elegir", async () => {
        const [c] = await consultaPg<{ causa: string; estado: string; monto: number }>(
          "select causa, estado, monto_base::float8 as monto from public.compensaciones where pedido_id = $1",
          [p.id],
        );
        expect(c).toEqual({ causa: "revocacion", estado: "esperando_eleccion", monto: total });
        const texto = await esperarCorreo(p.email, `Cancelaste tu compra ${p.numero}`);
        expect(texto).toContain(`Recibimos tu cancelación del pedido ${p.numero}.`);
        expect(texto).toContain(`Te devolvemos ${mxn(total)} de lo que pagaste.`);
        expect(texto).toContain(`• Reembolso por transferencia de ${mxn(total)}`);
        expect(texto).toContain(`• Saldo a favor de ${mxn(total)}`);
        expect(texto).toContain("Hacemos el reembolso a más tardar 5 días hábiles después de que confirmes tu cuenta.");
        expect(texto).not.toContain("No habías pagado nada");
        // Con el enlace privado a «Mi pedido» y quién le vende (LFPC).
        expect(texto).toMatch(/Ver mi pedido: https?:\/\/\S+\/p\/\S+/);
        expect(texto).toContain(`RFC ${PROVEEDOR_PRUEBA.rfc}`);
      });

      await test.step("3. A la tienda le llega «La clienta canceló»", async () => {
        const texto = await esperarCorreo(TIENDA, `La clienta canceló · ${p.numero}`);
        expect(texto).toContain(`La clienta canceló el pedido ${p.numero} desde «Mi pedido».`);
        expect(texto).toMatch(new RegExp(`Abrir en el panel: https?://\\S+/panel/pedidos/${p.id}`));
        await expect.poll(() => enviados(p.id, "cancelaste_tu_compra")).toBe(1);
        await expect.poll(() => enviados(p.id, "tienda_cancelacion_clienta")).toBe(1);
        expect(await cuantos(p.email, `Cancelaste tu compra ${p.numero}`)).toBe(1);
        expect(await cuantos(TIENDA, `La clienta canceló · ${p.numero}`)).toBe(1);
      });

      await test.step("4. «Mi pedido» la deja elegir cómo recibir su dinero", async () => {
        await clienta.reload();
        await expect(principal).toContainText(`Tienes ${mxn(total)} a tu favor por tu cancelación`);
        await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toBeVisible();
        await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda" })).toBeVisible();
      });
    } finally {
      await cerrarBandeja();
      await contexto.close();
    }
  });

  test("F5/8 y F5/13 · reembolso elegido, transferido, rebotado y pasado a saldo a favor, con sus correos", async ({
    page,
    browser,
  }) => {
    test.setTimeout(360_000);
    const cuenta = await crearUsuario();
    const p = await pedidoPagado(420, cuenta);
    // La tienda cancela un pedido pagado por una causa suya: la clienta elige cómo recibir su dinero.
    const r = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: "danada_antes_envio",
      p_destino: "ofrecer_eleccion",
    });
    const compensacionId = (r.data as { compensacion_id?: string } | null)?.compensacion_id ?? "";
    expect(r.error, r.error?.message).toBeNull();
    expect(compensacionId).not.toBe("");
    const compensacion = async () =>
      (
        await consultaPg<{
          estado: string;
          monto_de_pago: number;
          monto_transferir: number | null;
          monto_credito: number | null;
          transferir_antes_de: Date | null;
          transferido_en: Date | null;
          devuelta_en: Date | null;
          motivo_devolucion: string | null;
          referencia: string | null;
          cuentas: number;
        }>(
          `select c.estado, c.monto_de_pago::float8 as monto_de_pago, c.monto_transferir::float8 as monto_transferir,
                  c.monto_credito::float8 as monto_credito, c.transferir_antes_de, c.transferido_en, c.devuelta_en,
                  c.motivo_devolucion,
                  c.referencia,
                  (select count(*)::int from public.compensacion_cuentas cc where cc.compensacion_id = c.id) as cuentas
             from public.compensaciones c where c.id = $1`,
          [compensacionId],
        )
      )[0];
    // B5 T13 (8): lo esperado se calcula aparte. La tienda canceló antes de enviar: devuelve todo lo pagado.
    const [{ total: monto }] = await consultaPg<{ total: number }>(
      "select total::float8 as total from public.pedidos where id = $1",
      [p.id],
    );
    expect(monto).toBeGreaterThan(0);
    expect((await compensacion()).monto_de_pago).toBe(monto);

    await borrarCorreosPara(p.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    await abrirBandeja();
    try {
      const clienta = await contexto.newPage();

      await test.step("1. En «Mi pedido» elige el reembolso con su CLABE y el código del correo", async () => {
        const principal = await abrirMiPedido(clienta, p);
        await expect(principal).toContainText(`Tienes ${mxn(monto)} a tu favor por`);
        await principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" }).check();
        await principal.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
        await principal.getByLabel("Titular de la cuenta").fill("Ana Pérez");
        await principal.getByLabel("Banco", { exact: true }).fill("BBVA");
        const consiento = principal.getByLabel(/Doy mi consentimiento expreso/);
        if ((await consiento.count()) > 0) await consiento.check();
        await principal.getByRole("button", { name: "Continuar" }).click();
        await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
        const asunto = `Tu código para confirmar tu elección del pedido ${p.numero}`;
        const textoCodigo = await esperarCorreo(p.email, asunto);
        // El código queda atado a la CLABE: el correo dice a cuál va el dinero.
        expect(textoCodigo).toContain(`Es para tu pedido ${p.numero} para enviar ${mxn(monto)} a la CLABE terminada en 7899.`);
        await principal.getByLabel("Código de 6 dígitos").fill(await codigoDelCorreo(p.email, asunto));
        await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
        await expect.poll(async () => (await compensacion()).estado, { timeout: 15_000 }).toBe("por_transferir");
      });

      await test.step("2. «Registramos tu reembolso» a la clienta y «Reembolso por transferir» a la tienda", async () => {
        const c = await compensacion();
        expect(c.monto_transferir).toBe(monto);
        expect(c.cuentas).toBe(1);
        // B5 T13 (8): el plazo se calcula aparte (5 días hábiles desde que eligió, o desde que se puede
        // transferir si es después), como la prueba 3; no se lee de transferir_antes_de.
        const [{ antes }] = await consultaPg<{ antes: Date }>(
          `select public._mas_dias_habiles(greatest(c.elegido_en, c.disponible_desde), 5, true) as antes
             from public.compensaciones c where c.id = $1`,
          [compensacionId],
        );
        expect(new Date(c.transferir_antes_de!).getTime()).toBe(new Date(antes).getTime());
        const texto = await esperarCorreo(p.email, `Registramos tu reembolso · ${p.numero}`);
        expect(texto).toContain(`Te transferiremos ${mxn(monto)} a la CLABE terminada en 7899.`);
        expect(texto).toContain(`Lo hacemos a más tardar el ${fecha(antes)}.`);
        // La tienda canceló por una causa suya (T&C 9.1 a): la bonificación sigue a su alcance (Política 3.3).
        expect(texto).toContain(BONIFICACION);
        expect(texto).toContain("Si no fuiste tú, avísanos.");
        expect(texto).not.toContain(CLABE_PRUEBA);
        const tienda = await esperarCorreo(TIENDA, `Reembolso por transferir · ${p.numero}`);
        expect(tienda).toContain(`Transferir ${mxn(monto)} a la CLABE terminada en 7899.`);
        expect(tienda).toContain(`Plazo: ${fecha(antes)} (5 días hábiles).`);
        expect(tienda).not.toContain(CLABE_PRUEBA);
        await expect.poll(() => enviados(p.id, "reembolso_registrado")).toBe(1);
        await expect.poll(() => enviados(p.id, "tienda_reembolso_por_transferir")).toBe(1);
      });

      await test.step("2b. FX-01/12 · «Mi pedido» mientras está por transferir: todavía puede pasarlo a saldo a favor", async () => {
        const principal = await abrirMiPedido(clienta, p);
        await expect(principal).toContainText("Tu pedido está cancelado.");
        await expect(principal.getByRole("heading", { name: "¿Prefieres saldo a favor?" })).toBeVisible();
        await expect(principal).toContainText(`Como saldo a favor recibirías ${mxn(monto)}.`);
        await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toHaveCount(0);
      });

      await test.step("3. El panel lo marca transferido: «Te devolvimos tu dinero»", async () => {
        await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
        const tarjeta = tarjetaDe(page, p.numero);
        await expect(tarjeta).toContainText("terminada en 7899");
        await tarjeta.getByLabel("Clave de rastreo o referencia").fill("BNET0T19REEMB");
        await tarjeta.getByRole("button", { name: "Marcar transferido" }).click();
        await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
        await expect(tarjeta).toHaveCount(0);
        expect((await compensacion()).estado).toBe("transferido");
        const texto = await esperarCorreo(p.email, `Te devolvimos tu dinero · ${p.numero}`);
        expect(texto).toContain(`Te transferimos ${mxn(monto)} a la CLABE terminada en 7899.`);
        expect(texto).toContain("Referencia: BNET0T19REEMB.");
        await expect.poll(() => enviados(p.id, "reembolso_transferido")).toBe(1);
      });

      await test.step("3b. FX-01/12 · «Mi pedido» después de la transferencia: dice cuánto y cuándo se le devolvió y ya no hay nada que elegir", async () => {
        const principal = await abrirMiPedido(clienta, p);
        await expect(principal.locator('[aria-current="step"]')).toContainText("Cancelado");
        await expect(principal).toContainText("Tu pedido está cancelado.");
        // B5 T13 (9, revisión): no solo el correo; el día, el de la transferencia en hora del Centro.
        const { transferido_en } = await compensacion();
        expect(transferido_en).not.toBeNull();
        await expect(principal).toContainText(`Te devolvimos ${mxn(monto)} el ${fecha(transferido_en!)}.`);
        // T&C 10.7: «puedes cambiar a saldo a favor mientras no te lo hayamos transferido».
        await expect(principal.getByRole("heading", { name: "¿Prefieres saldo a favor?" })).toHaveCount(0);
        await expect(principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" })).toHaveCount(0);
        await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda" })).toHaveCount(0);
        await expect(principal.getByRole("button", { name: "Cancelar mi compra" })).toHaveCount(0);
      });

      await test.step("4. El banco la rechazó: «Reabrir» borra la CLABE y avisa «Tu banco rechazó la transferencia»", async () => {
        await page.goto(`/panel/reembolsos?pestana=historial&pedido=${p.id}`);
        const tarjeta = tarjetaDe(page, p.numero);
        await expect(tarjeta).toContainText("Transferido");
        await tarjeta.getByText("Reabrir (rebotó)", { exact: true }).click();
        await expect(tarjeta).toContainText("Solo si el banco rechazó la transferencia");
        await tarjeta.getByLabel("Qué pasó con la transferencia").fill("El banco la regresó: la cuenta está cancelada");
        await tarjeta.getByRole("button", { name: "Reabrir", exact: true }).click();
        const dialogo = page.locator("dialog[data-confirmacion][open]");
        await expect(dialogo).toContainText("vuelve a esperar la elección de la clienta y se borra la CLABE");
        await dialogo.locator("[data-confirmar]").click();
        await expect(tarjeta).toHaveCount(0);

        const c = await compensacion();
        expect(c).toMatchObject({
          estado: "esperando_eleccion",
          motivo_devolucion: "El banco la regresó: la cuenta está cancelada",
          monto_transferir: null,
          referencia: null,
          cuentas: 0,
        });
        expect(c.devuelta_en).not.toBeNull();
        const texto = await esperarCorreo(p.email, `Tu banco rechazó la transferencia · ${p.numero}`);
        expect(texto).toContain("Vuelve a elegir en «Mi pedido»: otra cuenta o saldo a favor.");
        await expect.poll(() => enviados(p.id, "reembolso_devuelto")).toBe(1);
        // El panel la vuelve a mostrar esperando su elección.
        await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
        await expect(tarjetaDe(page, p.numero)).toContainText("Esperando su elección");
        // B5 T13 (8): hasta aquí, cada correo salió una sola vez (el paso 5 borra los de la clienta).
        for (const asunto of [
          `Tu código para confirmar tu elección del pedido ${p.numero}`,
          `Registramos tu reembolso · ${p.numero}`,
          `Te devolvimos tu dinero · ${p.numero}`,
          `Tu banco rechazó la transferencia · ${p.numero}`,
        ])
          expect(await cuantos(p.email, asunto), asunto).toBe(1);
        expect(await cuantos(TIENDA, `Reembolso por transferir · ${p.numero}`)).toBe(1);
      });

      await test.step("5. La clienta pasa a saldo a favor en «Mi pedido»: «Tienes saldo a favor»", async () => {
        // El código anterior ya se usó: se borra su correo para leer el nuevo.
        await borrarCorreosPara(p.email);
        const principal = await abrirMiPedido(clienta, p);
        await expect(principal).toContainText(`Tienes ${mxn(monto)} a tu favor por`);
        // B5 T13 (9, revisión): rebotó, así que ya no dice que se le devolvió.
        await expect(principal).not.toContainText("Te devolvimos");
        await principal.getByRole("radio", { name: "Saldo a favor en la tienda" }).check();
        await expect(principal.getByLabel("CLABE (18 dígitos)")).toHaveCount(0);
        await principal.getByRole("button", { name: "Continuar" }).click();
        await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
        await principal
          .getByLabel("Código de 6 dígitos")
          .fill(await codigoDelCorreo(p.email, `Tu código para confirmar tu elección del pedido ${p.numero}`));
        await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
        await expect.poll(async () => (await compensacion()).estado, { timeout: 15_000 }).toBe("credito_emitido");

        const c = await compensacion();
        const [s] = await consultaPg<{ monto: number; expira_en: string | null; cuenta: boolean }>(
          `select s.monto::float8 as monto, s.expira_en::text as expira_en, s.cliente_id = $2 as cuenta
             from public.saldos_a_favor s join public.compensaciones c on c.saldo_id = s.id where c.id = $1`,
          [compensacionId, cuenta.clienteId],
        );
        // B5 T13 (8): igual al monto esperado (sin bono: la cancelación no es por retraso) y el correo,
        // contra lo esperado. El saldo que nace de dinero vale un año desde hoy (hora del Centro).
        expect(c.monto_credito).toBe(monto);
        const [{ vence }] = await consultaPg<{ vence: string }>(
          "select (((now() at time zone 'America/Mexico_City')::date + interval '1 year')::date)::text as vence",
        );
        expect(s).toEqual({ monto, expira_en: vence, cuenta: true });
        const texto = await esperarCorreo(p.email, `Tienes saldo a favor · ${p.numero}`);
        expect(texto).toContain(`Te dimos ${mxn(monto)} de saldo a favor.`);
        expect(texto).toContain("Lo usas al pagar un pedido con tu sesión iniciada, marcando «Usar mi saldo a favor».");
        expect(texto).toContain(`Vale hasta el ${fechaDia(vence)}. Te lo recordamos 30 días antes.`);
        expect(texto).toContain(BONIFICACION);
        await expect.poll(() => enviados(p.id, "credito_emitido")).toBe(1);
        // Ya no hay nada por elegir en «Mi pedido».
        await clienta.reload();
        await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda" })).toHaveCount(0);
        // B5 T13 (8): cada correo de este paso, una sola vez.
        expect(await cuantos(p.email, `Tu código para confirmar tu elección del pedido ${p.numero}`)).toBe(1);
        expect(await cuantos(p.email, `Tienes saldo a favor · ${p.numero}`)).toBe(1);
      });
    } finally {
      await cerrarBandeja();
      await contexto.close();
    }
  });

  test("F6/9 y F6/11 · pide devolver, el panel pulsa «Rechazar»: los correos y «Mi pedido» dicen por qué", async ({
    page,
    browser,
  }) => {
    test.setTimeout(300_000);
    const p = await pedidoPagado(310);
    await consultaPg("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-T19' where id = $1", [p.id]);
    await consultaPg(
      "update public.pedidos set estado = 'entregado', entregado_en = now() - interval '1 hour' where id = $1",
      [p.id],
    );
    await borrarCorreosPara(p.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    await abrirBandeja();
    try {
      const clienta = await contexto.newPage();
      const principal = await abrirMiPedido(clienta, p);

      await test.step("1. La clienta pide la devolución en «Mi pedido» con el código del correo", async () => {
        await principal.getByRole("button", { name: "Quiero devolverlo" }).click();
        await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
        const codigo = await codigoDelCorreo(p.email, `Tu código para cancelar o devolver tu compra ${p.numero}`);
        await principal.getByLabel("Código de 6 dígitos").fill(codigo);
        await principal.getByRole("button", { name: "Confirmar la devolución" }).click();
        await expect(principal).toContainText(/(Registramos|Recibimos) tu solicitud de devolución/, { timeout: 15_000 });
      });

      const [d] = await consultaPg<{ id: string; tipo: string; antes: Date }>(
        `select d.id, d.tipo::text as tipo,
                public._mas_dias_habiles(d.avisado_en, public._plazo('devolucion_envio_dias_habiles')::int) as antes
           from public.devoluciones d where d.pedido_id = $1 and d.estado = 'solicitada'`,
        [p.id],
      );
      expect(d.tipo).toBe("revocacion");

      await test.step("2. «Recibimos tu solicitud de devolución» y, a la tienda, «La clienta quiere devolver piezas»", async () => {
        const texto = await esperarCorreo(p.email, `Recibimos tu solicitud de devolución · ${p.numero}`);
        expect(texto).toContain("Regrésanos las piezas sin usar y con todo lo que traían (caja, empaques y accesorios).");
        expect(texto).toContain(
          "Mándalas a Av. Prueba 1, Centro, C.P. 39300, Acapulco de Juárez, Guerrero por una paquetería con número de rastreo o, si estás en Acapulco, entrégalas en persona en uno de nuestros puntos de entrega, en el día y la hora que acordemos por WhatsApp.",
        );
        expect(texto).toContain("El envío de regreso (paquetería y seguro) lo pagas tú; en un punto de entrega no hay costo.");
        expect(texto).toContain(
          `Envíanos o entréganos las piezas antes del ${fecha(d.antes)}; si necesitas más tiempo, escríbenos.`,
        );
        const tienda = await esperarCorreo(TIENDA, `La clienta quiere devolver piezas · ${p.numero}`);
        expect(tienda).toContain(
          `La clienta pidió devolver piezas del pedido ${p.numero} y debe enviarlas antes del ${fecha(d.antes)}.`,
        );
        await expect.poll(() => enviados(p.id, "devolucion_solicitada")).toBe(1);
        await expect.poll(() => enviados(p.id, "tienda_cancelacion_clienta")).toBe(1);
        // Es una devolución, no una cancelación: a la tienda no le llega «La clienta canceló».
        expect(await cuantos(TIENDA, `La clienta canceló · ${p.numero}`)).toBe(0);
      });

      await test.step("3. En el panel, «Rechazar»: llegó sin su empaque", async () => {
        await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
        const tarjeta = tarjetaDe(page, p.numero);
        await expect(tarjeta).toContainText("Solicitada");
        await tarjeta.getByText("Rechazar", { exact: true }).click();
        await tarjeta.getByLabel("Motivo del rechazo").selectOption("sin_empaque");
        await tarjeta.getByLabel("Nota interna (la clienta no la ve)").fill("Llegó en una bolsa, sin la caja (nota interna T19)");
        await tarjeta.getByRole("button", { name: "Rechazar devolución" }).click();
        const dialogo = page.locator("dialog[data-confirmacion][open]");
        await expect(dialogo).toContainText("A la clienta le llega un correo con el motivo.");
        await dialogo.locator("[data-confirmar]").click();
        await expect(tarjeta).toHaveCount(0);

        const [fila] = await consultaPg<{ estado: string; motivo_rechazo: string; comps: number }>(
          `select d.estado, d.motivo_rechazo,
                  (select count(*)::int from public.compensaciones c where c.pedido_id = d.pedido_id) as comps
             from public.devoluciones d where d.id = $1`,
          [d.id],
        );
        expect(fila).toEqual({ estado: "rechazada", motivo_rechazo: "sin_empaque", comps: 0 });
      });

      await test.step("4. «No pudimos aceptar tu devolución» dice el motivo, sin la nota interna", async () => {
        const texto = await esperarCorreo(p.email, `No pudimos aceptar tu devolución · ${p.numero}`);
        expect(texto).toContain("No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original.");
        expect(texto).toContain("Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.");
        expect(texto).toContain(PROFECO);
        expect(texto).not.toContain("nota interna T19");
        await expect.poll(() => enviados(p.id, "devolucion_rechazada")).toBe(1);
      });

      await test.step("5. «Mi pedido» dice por qué y que le regresan sus piezas sin costo", async () => {
        await clienta.reload();
        const caja = principal.locator("div").filter({ has: clienta.getByRole("heading", { name: "Tu devolución" }) }).last();
        await expect(caja).toContainText(
          "No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original. Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.",
        );
        await expect(caja).toContainText(PROFECO);
        await expect(principal).not.toContainText("nota interna T19");
      });

      await test.step("6. Cada correo salió una sola vez (B5 T13)", async () => {
        for (const asunto of [
          `Tu código para cancelar o devolver tu compra ${p.numero}`,
          `Recibimos tu solicitud de devolución · ${p.numero}`,
          `No pudimos aceptar tu devolución · ${p.numero}`,
        ])
          expect(await cuantos(p.email, asunto), asunto).toBe(1);
        expect(await cuantos(TIENDA, `La clienta quiere devolver piezas · ${p.numero}`)).toBe(1);
      });
    } finally {
      await cerrarBandeja();
      await contexto.close();
    }
  });

  // B5 T13 (9) · F5/3: con su sesión iniciada no se pide código para el saldo a favor (solo el reembolso
  // lo pide siempre, atado a la CLABE): se emite al momento, en su cuenta.
  test("F5/3 · con su sesión elige saldo a favor sin código: se emite al momento y lo ve en su cuenta", async ({
    browser,
  }) => {
    test.setTimeout(300_000);
    const cuenta = await crearUsuario();
    const p = await pedidoPagado(350, cuenta);
    const r = await jefa.sb.rpc("cancelar_pedido_panel", {
      p_pedido_id: p.id,
      p_motivo: "danada_antes_envio",
      p_destino: "ofrecer_eleccion",
    });
    expect(r.error, r.error?.message).toBeNull();
    const compensacionId = (r.data as { compensacion_id?: string } | null)?.compensacion_id ?? "";
    expect(compensacionId).not.toBe("");
    // Lo esperado, aparte: la tienda canceló antes de enviar y devuelve todo lo pagado, sin bono.
    const [{ total }] = await consultaPg<{ total: number }>(
      "select total::float8 as total from public.pedidos where id = $1",
      [p.id],
    );
    const [{ vence }] = await consultaPg<{ vence: string }>(
      "select (((now() at time zone 'America/Mexico_City')::date + interval '1 year')::date)::text as vence",
    );

    await borrarCorreosPara(p.email);
    const contexto = await nuevoContexto(browser);
    await abrirBandeja();
    try {
      const clienta = await contexto.newPage();
      await entrarPorPantalla(clienta, cuenta.email, cuenta.password);

      await test.step("1. En el detalle de su pedido elige «Saldo a favor en la tienda» y no se le pide código", async () => {
        await clienta.goto(`/cuenta/pedidos/${p.numero}`);
        const principal = clienta.getByRole("main");
        await expect(principal).toContainText(`Tienes ${mxn(total)} a tu favor por la cancelación de tu pedido pagado`);
        await principal.getByRole("radio", { name: "Saldo a favor en la tienda" }).check();
        await principal.getByRole("button", { name: "Continuar" }).click();
        await expect
          .poll(
            async () =>
              (
                await consultaPg<{ estado: string }>("select estado from public.compensaciones where id = $1", [
                  compensacionId,
                ])
              )[0].estado,
            { timeout: 15_000 },
          )
          .toBe("credito_emitido");
        await expect(principal.getByLabel("Código de 6 dígitos")).toHaveCount(0);
        await expect(principal.getByRole("radio", { name: "Saldo a favor en la tienda" })).toHaveCount(0);
        const [{ codigos }] = await consultaPg<{ codigos: number }>(
          "select count(*)::int as codigos from public.codigos_acceso where pedido_id = $1 and proposito = 'confirmar_compensacion'",
          [p.id],
        );
        expect(codigos).toBe(0);
      });

      await test.step("2. El saldo nace en su cuenta, por lo esperado y con un año de vigencia", async () => {
        const [s] = await consultaPg<{ monto: number; expira_en: string | null; cuenta: boolean; credito: number }>(
          `select s.monto::float8 as monto, s.expira_en::text as expira_en, s.cliente_id = $2 as cuenta,
                  c.monto_credito::float8 as credito
             from public.saldos_a_favor s join public.compensaciones c on c.saldo_id = s.id where c.id = $1`,
          [compensacionId, cuenta.clienteId],
        );
        expect(s).toEqual({ monto: total, expira_en: vence, cuenta: true, credito: total });
      });

      await test.step("3. «Tienes saldo a favor» le llega una vez, sin correo de código", async () => {
        const texto = await esperarCorreo(p.email, `Tienes saldo a favor · ${p.numero}`);
        expect(texto).toContain(`Te dimos ${mxn(total)} de saldo a favor.`);
        expect(texto).toContain(`Vale hasta el ${fechaDia(vence)}. Te lo recordamos 30 días antes.`);
        await expect.poll(() => enviados(p.id, "credito_emitido")).toBe(1);
        expect(await cuantos(p.email, `Tienes saldo a favor · ${p.numero}`)).toBe(1);
        expect(await cuantos(p.email, `Tu código para confirmar tu elección del pedido ${p.numero}`)).toBe(0);
      });

      await test.step("4. Lo ve en «Mis preventas y saldo» de su cuenta", async () => {
        await clienta.goto("/cuenta/preventas");
        const principal = clienta.getByRole("main");
        await expect(principal).toContainText("Saldo a favor disponible");
        await expect(principal).toContainText(`${mxn(total)} · Vence el ${fechaDia(vence)}`);
      });
    } finally {
      await cerrarBandeja();
      await contexto.close();
    }
  });
});

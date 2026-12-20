/**
 * B5-bis T14 · Cancelar solo la preventa como prometen los T&C 8.2 y 8.3, de punta a punta y con la
 * tienda encendida. Un pedido mixto (existencia $300 + preventa $100 al 50 %) con lo de existencia ya
 * enviado aparte y la preventa sin enviar:
 *  1. «Mi pedido», con el saldo ya aprobado: «Cancelar solo mi preventa» con el código que le llega
 *     por correo; se cancela solo la preventa y le llega «Cancelaste tu compra» con lo que pagó por
 *     ella (anticipo + saldo) y el envío que ya no se usa;
 *  2. el panel, con el comprobante del saldo en revisión: «Cancelar solo la preventa (la clienta lo
 *     pidió)» con la constancia (medio, teléfono y su mensaje) y lo que llegó del saldo; la constancia
 *     queda en la compensación y en la bitácora, y le llega «Cancelaste tu compra».
 * B6 T10 (13, F3/6): y un mixto con lo de existencia SIN enviar (anticipo verificado): en «Mi pedido»
 * elige «Solo la preventa» en «¿Qué quieres cancelar?»; lo de existencia se le envía y le llega
 * «Cancelaste tu compra» con el anticipo.
 * La bandeja de avisos queda en pausa (encenderTienda) salvo mientras corre cada caso: entonces los
 * avisos salen al Mailpit de la pila (como en postventa-correos.encendido.spec.ts). La spec se salta si
 * `RESEND_API_KEY` no viene vacía en la orden: así nunca manda correos reales.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/cancelar-solo-preventa.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Locator } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { borrarCorreosPara, codigoDelCorreo, esperarCorreo } from "./helpers/mailpit";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { conComprobante, consultaPg, rpcServidor } from "./helpers/pedido-confiable";
import { pedir, rondaDe, type PedidoCreado } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida; la clienta va en un
// contexto aparte, sin sesión (`nuevoContexto`), por su enlace privado.
test.use({ storageState: ESTADO_SESION });

const ACEPTA_PREVENTA = { acepta_terminos: true, acepta_privacidad: true, acepta_pena_preventa: true };
const GUIA = "GUIA-B5BIS-T14";
const SOLO_PREVENTA = "Cancelar solo la preventa (la clienta lo pidió)";
const NOTA = "Me escribió por correo: ya no quiero la preventa, cancélenla";
/** Los avisos «para la tienda» van aquí mientras la bandeja está abierta (`avisos.correos_tienda`). */
const TIENDA = `${MARCA}-tienda@saskesita.test`;

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** Pulsa un botón hasta que pase lo esperado (el clic puede caer antes de hidratar). */
async function pulsarHasta(boton: Locator, listo: () => Promise<boolean>): Promise<void> {
  await expect(async () => {
    if (!(await listo())) await boton.click({ timeout: 2_000 });
    expect(await listo()).toBe(true);
  }).toPass({ timeout: 30_000 });
}

/** Abre la bandeja: lo que esta corrida dejó esperando se descarta (solo sale lo del paso que se prueba). */
async function abrirBandeja(): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_b5bis_t14'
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

interface Mixto extends PedidoCreado {
  token: string;
  email: string;
  /** Lo que se cobró de envío en el pedido (lo que se devuelve si ya no queda nada por enviarle). */
  envio: number;
  saldoId: string;
}

/** Lo que la preventa se llevó en la compensación de la clienta y la constancia, si la hay. */
interface CompLeida {
  causa: string;
  monto: number;
  medio: string | null;
  nota: string | null;
}

test.describe("E2E · cancelar solo la preventa como dicen los T&C 8.2 y 8.3 (B5-bis T14)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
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
    await cerrarBandeja();
    await apagarTienda();
    await limpiarTodo();
    await borrarCorreosPara(TIENDA);
  });

  /**
   * Mixto con el anticipo verificado, lo de existencia enviado aparte (la clienta pagó el envío extra)
   * y la preventa ya llegada: nace el saldo ($50), pendiente.
   */
  async function mixtoConSaldo(): Promise<Mixto> {
    const ex = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearVariante({ precio: 100, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: ex.varianteId, cantidad: 1 },
        { variante_id: pv.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    const token = p.respuesta.token as string;
    await aprobarPorRpc(jefa, p);
    // B6 T10 (2): el panel no acepta un aviso anterior a la compra; el caso del panel avisa hace 10 minutos.
    await consultaPg("update public.pedidos set creado_en = creado_en - interval '1 hour' where id = $1", [p.id]);
    await consultaPg(
      `update public.pedido_items
          set llegada_prometida = (now() at time zone 'America/Mexico_City')::date - 1
        where pedido_id = $1 and es_preventa`,
      [p.id],
    );
    const { pago_id: cargoId } = await rpcServidor<{ pago_id: string }>("pedir_envio_existencia", {
      p_numero: p.numero,
      p_token: token,
      p_auth_uid: null,
    });
    const [cargo] = await consultaPg<{ monto: string; estado: string }>(
      "select monto::text as monto, estado::text as estado from public.pagos where id = $1",
      [cargoId],
    );
    if (cargo.estado === "pendiente") {
      await conComprobante(cargoId);
      const r = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: cargoId,
        p_comprobante_ids: await rondaDe(cargoId),
        p_monto_recibido: Number(cargo.monto),
        p_referencia: null,
      });
      expect(r.error, r.error?.message).toBeNull();
    }
    const enviar = await jefa.sb.rpc("enviar_lo_de_existencia", {
      p_pedido_id: p.id,
      p_paqueteria: "estafeta",
      p_guia: GUIA,
    });
    expect(enviar.error, enviar.error?.message).toBeNull();
    const preventa = (
      await consultaPg<{ id: string }>("select id from public.pedido_items where pedido_id = $1 and es_preventa", [p.id])
    )[0].id;
    const llegada = await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [preventa] });
    expect(llegada.error, llegada.error?.message).toBeNull();
    const [pedido] = await consultaPg<{ email: string; envio: number; estado: string }>(
      "select email, envio_costo::float8 as envio, estado::text as estado from public.pedidos where id = $1",
      [p.id],
    );
    expect(pedido.estado).toBe("preventa_anticipo");
    const [saldo] = await consultaPg<{ id: string; monto: number }>(
      "select id, monto::float8 as monto from public.pagos where pedido_id = $1 and concepto = 'saldo' and estado = 'pendiente'",
      [p.id],
    );
    expect(saldo.monto).toBe(50);
    return { ...p, token, email: pedido.email, envio: pedido.envio, saldoId: saldo.id };
  }

  const leerPedido = async (id: string) =>
    (
      await consultaPg<{ estado: string; guia: string | null; preventa_causa: string | null }>(
        `select p.estado::text as estado, p.guia_tracking as guia,
                (select i.cancelacion_causa::text from public.pedido_items i
                  where i.pedido_id = p.id and i.es_preventa) as preventa_causa
           from public.pedidos p where p.id = $1`,
        [id],
      )
    )[0];

  const compensaciones = (id: string) =>
    consultaPg<CompLeida>(
      `select causa::text as causa, (monto_de_pago + monto_de_saldo)::float8 as monto,
              constancia->>'medio' as medio, constancia->>'nota' as nota
         from public.compensaciones
        where pedido_id = $1 and estado::text not in ('cancelada', 'sin_efecto', 'propuesta')
        order by causa`,
      [id],
    );

  /** «Cancelaste tu compra»: lo pagado por la preventa (anticipo + saldo) y el envío que ya no se usa. */
  async function revisarCorreo(p: Mixto): Promise<void> {
    const texto = await esperarCorreo(p.email, `Cancelaste tu compra ${p.numero}`);
    expect(texto).toContain(`Recibimos tu cancelación del pedido ${p.numero}.`);
    expect(texto).toContain(`${mxn(100)} de lo que pagaste`);
    if (p.envio > 0) expect(texto).toContain(`${mxn(p.envio)} del envío que ya no hace falta`);
    expect(texto).not.toContain(mxn(300));
    expect(texto).not.toContain("No habías pagado nada");
  }

  test("«Mi pedido»: con el saldo aprobado, «Cancelar solo mi preventa» con el código y «Cancelaste tu compra»", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const p = await mixtoConSaldo();
    await conComprobante(p.saldoId);
    const aprobar = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.saldoId,
      p_comprobante_ids: await rondaDe(p.saldoId),
      p_monto_recibido: 50,
      p_referencia: null,
    });
    expect(aprobar.error, aprobar.error?.message).toBeNull();
    expect((await leerPedido(p.id)).estado).toBe("pagado");

    await borrarCorreosPara(p.email);
    const contexto = await nuevoContexto(browser);
    await abrirBandeja();
    try {
      const clienta = await contexto.newPage();
      const principal = clienta.getByRole("main");
      await clienta.goto(`/p/${p.token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await clienta.waitForLoadState("networkidle");

      await test.step("1. «Mi pedido» ofrece cancelar solo la preventa y dice lo que se devuelve (8.3)", async () => {
        await expect(principal).toContainText("Lo de existencia ya te lo enviamos, así que aquí cancelas solo la preventa.");
        await expect(principal).toContainText("Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella.");
        await expect(principal.getByRole("button", { name: "Cancelar mi compra" })).toHaveCount(0);
      });

      await test.step("2. «Cancelar solo mi preventa» con el código que le llega por correo", async () => {
        const campo = principal.getByLabel("Código de 6 dígitos");
        await expect(async () => {
          if (!(await campo.isVisible())) {
            await principal.getByRole("button", { name: "Cancelar solo mi preventa" }).click({ timeout: 2_000 });
          }
          await expect(campo).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        const codigo = await codigoDelCorreo(p.email, `Tu código para cancelar o devolver tu compra ${p.numero}`);
        await campo.fill(codigo);
        await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
        await expect.poll(async () => (await leerPedido(p.id)).preventa_causa, { timeout: 15_000 }).toBe("revocacion");
      });

      await test.step("3. En la base: solo la preventa; lo de existencia se queda con ella", async () => {
        const leido = await leerPedido(p.id);
        expect(leido).toMatchObject({ estado: "enviado", guia: GUIA });
        const comps = await compensaciones(p.id);
        expect(comps.find((c) => c.causa === "revocacion")?.monto, "anticipo $50 + saldo $50").toBe(100);
        expect(comps.find((c) => c.causa === "envio_no_prestado")?.monto ?? 0).toBe(p.envio);
      });

      await test.step("4. Le llega «Cancelaste tu compra»", async () => {
        await revisarCorreo(p);
      });
    } finally {
      await cerrarBandeja();
      await contexto.close();
    }
  });

  test("panel: con el comprobante del saldo en revisión, «Cancelar solo la preventa (la clienta lo pidió)» con la constancia", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await aceptarConfirmaciones(page);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const p = await mixtoConSaldo();
    await conComprobante(p.saldoId);
    await borrarCorreosPara(p.email);

    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = page.getByRole("region", { name: "Cancelar pedido" });
    const dijo = zona.getByLabel("Qué dijo la clienta (copia su mensaje)");

    await test.step("1. Sigue diciendo que hay un comprobante por revisar, y ofrece la acción", async () => {
      await expect(zona).toContainText("Hay un comprobante por revisar");
      await pulsarHasta(zona.getByRole("button", { name: SOLO_PREVENTA }), () => dijo.isVisible());
    });

    // «Cuenta desde que nos avisas» (8.2): avisó hace 10 minutos, en la hora del navegador.
    const avisoLocal = await page.evaluate(() => {
      const d = new Date(Date.now() - 10 * 60_000);
      d.setSeconds(0, 0);
      return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    });
    const hoyCentro = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());

    await test.step("2. La constancia y lo que llegó del saldo", async () => {
      await zona.getByLabel("¿Por dónde avisó?").selectOption("correo");
      await zona.getByLabel("Cuándo avisó (vacío = ahora)").fill(avisoLocal);
      await dijo.fill(NOTA);
      await zona.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
      await expect(zona.getByLabel("Cuánto llegó del saldo en total (suma todas sus transferencias)")).toHaveValue("50");
      await zona.getByLabel("Fecha de la transferencia (vacío = hoy)").fill(hoyCentro);
      await abrirBandeja();
      await pulsarHasta(
        zona.getByRole("button", { name: "Registrar que canceló la preventa" }),
        async () => (await leerPedido(p.id)).preventa_causa === "revocacion",
      );
    });

    try {
      await test.step("3. En la base: el saldo registrado, solo la preventa cancelada y la constancia", async () => {
        expect(await leerPedido(p.id)).toMatchObject({ estado: "enviado", guia: GUIA });
        const [saldo] = await consultaPg<{ estado: string }>("select estado::text as estado from public.pagos where id = $1", [
          p.saldoId,
        ]);
        expect(saldo.estado).toBe("aprobado");
        const revocacion = (await compensaciones(p.id)).find((c) => c.causa === "revocacion");
        expect(revocacion).toMatchObject({ monto: 100, medio: "correo", nota: NOTA });
        // La preventa quedó cancelada desde el aviso (hace 10 minutos), no desde que se registró.
        const [{ minutos }] = await consultaPg<{ minutos: number }>(
          `select extract(epoch from now() - cancelado_en)::float8 / 60 as minutos
             from public.pedido_items where pedido_id = $1 and es_preventa`,
          [p.id],
        );
        expect(minutos).toBeGreaterThan(5);
        const bitacora = await consultaPg<{ momento: string; medio: string }>(
          `select datos_despues->>'momento' as momento, datos_despues->'constancia'->>'medio' as medio
             from public.auditoria_pedidos where registro_id = $1 and accion = 'CANCELAR_SOLO_PREVENTA'`,
          [p.id],
        );
        expect(bitacora).toEqual([{ momento: "comprobante_en_revision", medio: "correo" }]);
      });

      await test.step("4. Le llega «Cancelaste tu compra»", async () => {
        await revisarCorreo(p);
      });
    } finally {
      await cerrarBandeja();
    }
  });

  test("«Mi pedido» (F3/6): con lo de existencia sin enviar elige «Solo la preventa» y le llega «Cancelaste tu compra»", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    // Mixto con el anticipo verificado (8.2) y nada enviado: hoy pagó existencia $300 + anticipo $50 + envío.
    const ex = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearVariante({ precio: 100, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: ex.varianteId, cantidad: 1 },
        { variante_id: pv.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    const token = p.respuesta.token as string;
    await aprobarPorRpc(jefa, p);
    const [pedido] = await consultaPg<{ email: string; estado: string }>(
      "select email, estado::text as estado from public.pedidos where id = $1",
      [p.id],
    );
    expect(pedido.estado).toBe("preventa_anticipo");

    await borrarCorreosPara(pedido.email);
    const contexto = await nuevoContexto(browser);
    await abrirBandeja();
    try {
      const clienta = await contexto.newPage();
      const principal = clienta.getByRole("main");
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await clienta.waitForLoadState("networkidle");
      const soloMiPreventa = principal.getByRole("button", { name: "Cancelar solo mi preventa" });

      await test.step("1. «¿Qué quieres cancelar?»: elige «Solo la preventa» y lo que se promete cambia (8.3)", async () => {
        await expect(principal.getByRole("group", { name: "¿Qué quieres cancelar?" })).toBeVisible();
        await expect(principal).toContainText("Te devolvemos el 100 % de lo que pagaste");
        await expect(principal).not.toContainText("Lo de existencia ya te lo enviamos");
        // Ida y vuelta por «Todo el pedido»: el clic puede caer antes de hidratar.
        await expect(async () => {
          if (!(await soloMiPreventa.isVisible())) {
            await principal.getByRole("radio", { name: "Todo el pedido" }).click({ timeout: 2_000 });
            await principal.getByRole("radio", { name: "Solo la preventa (lo de existencia te lo enviamos)" }).click({ timeout: 2_000 });
          }
          await expect(soloMiPreventa).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        await expect(principal).toContainText("Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella.");
        await expect(principal.getByRole("button", { name: "Cancelar mi compra" })).toHaveCount(0);
      });

      await test.step("2. «Cancelar solo mi preventa» con el código que le llega por correo", async () => {
        const campo = principal.getByLabel("Código de 6 dígitos");
        await expect(async () => {
          if (!(await campo.isVisible())) await soloMiPreventa.click({ timeout: 2_000 });
          await expect(campo).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        const codigo = await codigoDelCorreo(pedido.email, `Tu código para cancelar o devolver tu compra ${p.numero}`);
        await campo.fill(codigo);
        await principal.getByRole("button", { name: "Confirmar la cancelación" }).click();
        await expect.poll(async () => (await leerPedido(p.id)).preventa_causa, { timeout: 15_000 }).toBe("revocacion");
        await expect(principal).toContainText("Cancelaste la preventa. Te escribimos por correo.");
      });

      await test.step("3. En la base: solo la preventa; lo de existencia sigue vivo y sale con su envío", async () => {
        expect(await leerPedido(p.id)).toMatchObject({ estado: "pagado", guia: null });
        const vivos = await consultaPg<{ es_preventa: boolean }>(
          "select es_preventa from public.pedido_items where pedido_id = $1 and cancelado_en is null",
          [p.id],
        );
        expect(vivos).toEqual([{ es_preventa: false }]);
        const comps = await compensaciones(p.id);
        expect(comps.map((c) => c.causa), "el envío sí se usa: no hay envio_no_prestado").toEqual(["revocacion"]);
        expect(comps[0].monto, "el anticipo de la preventa").toBe(50);
      });

      await test.step("4. Le llega «Cancelaste tu compra» con el anticipo", async () => {
        const texto = await esperarCorreo(pedido.email, `Cancelaste tu compra ${p.numero}`);
        expect(texto).toContain(`Recibimos tu cancelación del pedido ${p.numero}.`);
        expect(texto).toContain(`${mxn(50)} de lo que pagaste`);
        expect(texto).not.toContain(mxn(300));
        expect(texto).not.toContain("del envío que ya no hace falta");
        expect(texto).not.toContain("No habías pagado nada");
      });
    } finally {
      await cerrarBandeja();
      await contexto.close();
    }
  });
});

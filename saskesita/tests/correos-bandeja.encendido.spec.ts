/**
 * B7-bis T8 · Los correos de punta a punta (área 8 de la matriz y avisos), con la tienda encendida:
 * cada paso del negocio termina en un correo que sale de la bandeja real por la ruta real
 * (/api/avisos/procesar con la clave del cron, lo que hace pg_net cada 5 minutos) y llega al Mailpit
 * de la pila (playwright.config.ts pone CORREO_PRUEBA_MAILPIT con PRUEBA_ENCENDIDO=1 y sin clave de
 * Resend). Los pasos del negocio corren con la bandeja en pausa (encenderTienda): así ningún correo
 * sale por el after() de la acción y todos salen por la ruta.
 *  1. FX-13/1, FX-13/3, FX-01/2, PV-03/8 y PANT-API/6 · «Pausar los avisos» en Configuración (con su
 *     nota: qué sale, qué caduca, que los plazos de pago siguen corriendo y «Extender en bloque»): en
 *     pausa no sale nada de la bandeja (el código que pide la clienta sí sale); al quitarla salen
 *     «Recibimos tu pedido» (con los datos bancarios y «Ver mi pedido», que abre el pedido; con el
 *     anticipo, el saldo y la fecha estimada en una preventa) y «Pedido nuevo» a la tienda, y lo que
 *     caducó durante la pausa se descarta sin salir.
 *  2. FX-13/3 · el plazo del saldo de una preventa con la pausa (T&C 6.5 y 6.9; aviso de preventas
 *     2.3): arranca cuando sale el «¡Llegó!» que esperaba (7 días desde el correo, no desde la
 *     llegada); si el «¡Llegó!» caducó, no arranca y «Esperando pago» ofrece «Ya le avisé»; si el
 *     recordatorio y la gracia no salieron, al vencer se recorre el plazo en lugar de cobrar la pena, y
 *     si la pausa sigue, al tercer vencimiento se cancela sin pena con un saldo a favor que no caduca.
 *  3. P7/12 · la ronda de comprobantes: «Comprobante por revisar» a la tienda, «Recibimos tu
 *     comprobante», «Verificamos tu pago» y «Necesitamos otro comprobante».
 *  4. P18/11 · la bandeja reintenta lo que falla, lo descarta al octavo intento y no manda lo caducado.
 *  5. P9/7 y PANT-API/5 · el correo diario de stock bajo por /api/cron/stock-bajo.
 * La spec se salta si `RESEND_API_KEY` no viene vacía en la orden: así nunca manda correos reales.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/correos-bandeja.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { formatearInstante } from "../src/lib/fechas";
import { nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda, revalidarConfig } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearPreventaProducto, verificar } from "./helpers/fila";
import { correosPara, esperarCorreo, urlMailpit } from "./helpers/mailpit";
import { aprobarEnTarjeta, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1, rechazarEnTarjeta, tarjetaDe } from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { entregarAvisosSaldo, fijarRegla, terminosConL2, vencerSaldo } from "./helpers/preventas-bd";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import {
  correoSimulacion,
  ir,
  llenarCarrito,
  llenarCheckout,
  mxn,
  numeroAlConfirmar,
  pedidoEnBase,
} from "./helpers/simulacion";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14); la clienta,
// en un contexto aparte, sin sesión y con su propia IP (`nuevoContexto`).
test.use({ storageState: ESTADO_SESION });

const ACEPTA = { acepta_terminos: true, acepta_privacidad: true };
const ACEPTA_PREVENTA = { ...ACEPTA, acepta_pena_preventa: true };
/** Los avisos «para la tienda» van aquí mientras corre esta spec (`avisos.correos_tienda`). */
const TIENDA = `${MARCA}-tienda-t8@saskesita.test`;
const CLAVE_CARRITO = "saskesita_carrito_v1";
const CRON = { authorization: `Bearer ${process.env.CRON_SECRET}` };
/**
 * Lo que el panel le explica a la dueña junto a la casilla (B7-bis T8), un párrafo por renglón: qué
 * sale en la pausa y qué caduca; que los plazos de pago siguen corriendo y, sin su recordatorio, se
 * recorren (T&C 4.2; B7-ter T1) y qué hacer; y qué pasa con las preventas (T&C 6.5, 6.9 y 14.2).
 */
const NOTA_PAUSA = [
  "En pausa no sale ningún aviso, ni a las clientas ni a la tienda; sí salen los códigos que pide la " +
    "clienta, los correos para confirmar su cuenta o cambiar su contraseña y el correo diario de stock " +
    "bajo. Al quitar la pausa sale lo que esperaba, salvo lo que ya caducó: «Recibimos tu pedido» caduca " +
    "a las 24 horas, «¡Llegó tu preventa!» a los 7 días y cada recordatorio de pago al vencer su plazo.",
  // B7-ter T1 (D-c; T&C 4.2): el pedido por transferencia sin su recordatorio ya no vence a las 48 horas.
  "Los plazos para pagar siguen corriendo. Si por la pausa a un pedido por transferencia no le salió su " +
    "recordatorio, al vencer no se cancela: su plazo se recorre 24 horas, hasta dos veces, y si sigue sin " +
    "salir se cancela. Si la pausa dura, usa «Extender en bloque» en Comprobantes, pestaña «Esperando " +
    "pago»: alarga los pagos que vencen en las próximas 24 horas.",
  "El plazo para pagar el saldo de una preventa empieza cuando sale su «¡Llegó!»; si caducó, avísale por " +
    "WhatsApp y pulsa «Ya le avisé» en Comprobantes, pestaña «Esperando pago». Si por la pausa no le salió " +
    "su recordatorio o el aviso de su gracia, al vencer no se cobra la pena: su plazo se recorre hasta dos " +
    "veces y, si siguen sin salir, la preventa se cancela y lo que pagó queda como saldo a favor que no caduca.",
];

/** Un instante como lo escriben los correos de preventa (`fin`): «28 de diciembre de 2026, 23:59 (hora del Centro)». */
const fin = (instante: Date | string) =>
  `${formatearInstante(new Date(instante).toISOString(), { day: "numeric", month: "long", year: "numeric" })}, 23:59 (hora del Centro)`;
/** La fecha y hora como las escriben los correos (`fechaHora`). */
const enCentro = (instante: Date | string) =>
  `${formatearInstante(new Date(instante).toISOString(), {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  })} (hora del Centro)`;
/** Columnas `date` (sin hora), como `mesAnio` y `dia` de las plantillas: en UTC, para no recorrerlas un día. */
const enUtc = (d: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-MX", { ...o, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

/** La bandeja con la lista de la tienda de esta spec, en pausa o abierta, por SQL. */
async function bandeja(pausado: boolean): Promise<void> {
  await consultaPg(
    `update public.configuracion
        set valor = valor || jsonb_build_object('pausado', $1::boolean, 'correos_tienda', jsonb_build_array($2::text))
      where clave = 'avisos'`,
    [pausado, TIENDA],
  );
}

const configAvisos = async () =>
  (await consultaPg<{ valor: unknown }>("select valor from public.configuracion where clave = 'avisos'"))[0].valor;

/** Una vuelta del disparador, como pg_net: la ruta real con la clave del cron. */
async function procesar(request: APIRequestContext): Promise<{ ok: boolean; enviados: number; fallidos: number }> {
  const r = await request.post("/api/avisos/procesar", { headers: CRON });
  expect(r.status(), await r.text()).toBe(200);
  return r.json();
}

/** Saca de la bandeja (hasta 20 por vuelta) hasta que el correo `asunto` llega a `para`. Devuelve su texto. */
async function correoDeLaBandeja(request: APIRequestContext, para: string, asunto: string): Promise<string> {
  let texto = "";
  await expect
    .poll(
      async () => {
        await procesar(request);
        texto = await esperarCorreo(para, asunto, 1_500).catch(() => "");
        return texto !== "";
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe(true);
  return texto;
}

/** Vuelve a correr la ruta hasta que `listo()` se cumple (el aviso que se espera ya pasó por el trabajador). */
async function procesarHasta(request: APIRequestContext, listo: () => Promise<boolean>): Promise<void> {
  await expect
    .poll(
      async () => {
        await procesar(request);
        return listo();
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe(true);
}

/** El enlace «Ver mi pedido» del correo, como ruta del servidor de la prueba. */
function enlaceDelCorreo(texto: string): string {
  const url = texto.match(/Ver mi pedido: (https?:\/\/\S+\/p\/skp_\S+)/)?.[1];
  expect(url, "el correo trae el enlace a «Mi pedido»").toBeTruthy();
  return new URL(url!).pathname;
}

interface EstadoAviso {
  id: string;
  enviado: boolean;
  descartado: boolean;
  ultimo_error: string | null;
  intentos: number;
  tomado: boolean;
}

const avisosDe = (pedidoId: string, tipo: string) =>
  consultaPg<EstadoAviso>(
    `select id::text, enviado_en is not null as enviado, descartado_en is not null as descartado, ultimo_error,
            intentos, tomado_en is not null as tomado
       from public.avisos where pedido_id = $1 and tipo = $2 order by id`,
    [pedidoId, tipo],
  );

/** Lo que esos pedidos tenían esperando se descarta: así solo sale lo del paso que se prueba. */
async function descartarPendientes(pedidoIds: string[]): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_t8'
      where pedido_id = any($1::uuid[]) and enviado_en is null and descartado_en is null`,
    [pedidoIds],
  );
}

/** Desde 10 «Pedido nuevo» enviados en la última hora, tomar_avisos (0036) junta los que esperan en un solo correo. */
const AGRUPA_DESDE = 10;

/**
 * Antes de abrir la bandeja, TODO lo que espera y no es de los pedidos de esta prueba se descarta (como
 * `abrirBandeja` de postventa-correos): así no sale junto con lo de esta prueba ni la empuja a agrupar
 * los «Pedido nuevo». B7-ter T3 ([28]): sin filtrar por la MARCA, porque en la pasada con la tienda
 * encendida cada proyecto corre en otro proceso con otra MARCA, y los pedidos de la clienta QA sembrada
 * no la llevan. El proyecto `encendido` corre con `--workers 1`: nadie más espera su correo a la vez.
 * Y si los «Pedido nuevo» que ya salieron en la última hora, más los de esta prueba, llegan al
 * agrupado, falla aquí y lo dice, en lugar de agotar los 90 s esperando un correo que salió agrupado.
 */
async function descartarAjenos(propios: string[]): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_t8'
      where enviado_en is null and descartado_en is null
        and (pedido_id is null or not (pedido_id = any($1::uuid[])))`,
    [propios],
  );
  const [{ enviados, suyos }] = await consultaPg<{ enviados: number; suyos: number }>(
    `select (select count(*)::int from public.avisos
              where tipo = 'tienda_pedido_nuevo' and enviado_en > now() - interval '1 hour') as enviados,
            (select count(*)::int from public.avisos
              where tipo = 'tienda_pedido_nuevo' and enviado_en is null and descartado_en is null
                and pedido_id = any($1::uuid[])) as suyos`,
    [propios],
  );
  // El último de los suyos sale con `enviados + suyos − 1` ya enviados en la hora.
  expect(
    enviados + suyos - 1,
    `Ya salieron ${enviados} «Pedido nuevo» en la última hora y esta prueba manda ${suyos}: desde ` +
      `${AGRUPA_DESDE} en una hora tomar_avisos los junta en un solo correo y esta prueba espera cada uno ` +
      "por separado. Espera a que pase la hora o corre esta spec sola.",
  ).toBeLessThan(AGRUPA_DESDE);
}

const emailDe = async (pedidoId: string) =>
  (await consultaPg<{ email: string }>("select email from public.pedidos where id = $1", [pedidoId]))[0].email;

/** Cuántos correos de `para` llevan ese asunto. */
const cuantos = async (para: string, asunto: string) =>
  (await correosPara(para)).filter((c) => c.Subject === asunto).length;

/** Una preventa en el carrito (localStorage, como el botón «Apartar») y el checkout abierto. */
async function carritoConPreventa(page: Page, varianteId: string, precio: number, slug: string, fecha: string) {
  const articulos = [
    {
      varianteId, slug, nombre: "Figura en preventa", categoria: "Figura", emoji: "🎎", varianteDesc: null,
      precio, esPreventa: true, anticipoPct: 50, cantidad: 1, stockMax: 99, fechaEstimada: fecha,
    },
  ];
  await ir(page, "/checkout");
  await page.evaluate(([clave, valor]) => localStorage.setItem(clave, valor), [CLAVE_CARRITO, JSON.stringify(articulos)] as const);
  await ir(page, "/checkout");
}

/** Sube un comprobante desde «Mi pedido» y espera a que la tienda web lo reciba. */
async function subirComprobante(clienta: Page) {
  await clienta
    .locator('input[type="file"][aria-label="Subir comprobante"]')
    .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
  await expect(clienta.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({ timeout: 30_000 });
}

test.describe("E2E · los correos de punta a punta, por la bandeja real y su ruta (B7-bis T8)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
  // Nunca correos reales: sin `RESEND_API_KEY=` (vacía) en la orden, el servidor de prueba tomaría la
  // clave del .env.local y la bandeja abierta mandaría correos de verdad.
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  let jefa: UsuarioPrueba;
  const pagos: string[] = [];
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterEach(async () => {
    // Como la deja encenderTienda: en pausa (y sin la lista de esta spec).
    await consultaPg(
      `update public.configuracion set valor = valor || jsonb_build_object('pausado', true, 'correos_tienda', '[]'::jsonb)
        where clave = 'avisos'`,
    );
  });
  test.afterAll(async () => {
    test.setTimeout(120_000);
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidos = await consultaPg<{ archivo_url: string }>(
      "select archivo_url from public.comprobantes where pago_id = any($1::uuid[]) and archivo_url is not null",
      [pagos],
    );
    await borrarSubidasDePrueba(subidos.map((c) => c.archivo_url));
    await limpiarTodo();
  });

  test("FX-13 · «Pausar los avisos» en Configuración: en pausa no sale nada de la bandeja; al quitarla sale lo que esperaba y lo caducado se descarta (FX-01/2, PV-03/8)", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(420_000);
    // Parte de la bandeja abierta con la lista de esta spec: la dueña la pausa por la pantalla.
    await bandeja(false);
    const correos = page.getByRole("region", { name: "Correos de la tienda" });
    const pausa = correos.getByRole("checkbox", { name: "Pausar los avisos", exact: true });
    const guardarPausa = async (pausar: boolean) => {
      await ir(page, "/panel/configuracion");
      await expect(correos.getByLabel("Correos que reciben los avisos de la tienda (uno por línea)")).toHaveValue(TIENDA);
      await expect(pausa).toBeChecked({ checked: !pausar });
      await expect(async () => {
        await pausa.setChecked(pausar, { timeout: 2_000 });
        await expect(pausa).toBeChecked({ checked: pausar, timeout: 1_000 });
      }).toPass({ timeout: 20_000 });
      await correos.getByRole("button", { name: "Guardar correos" }).click();
      await expect.poll(configAvisos, { timeout: 20_000 }).toEqual({ pausado: pausar, correos_tienda: [TIENDA] });
      await ir(page, "/panel/configuracion");
      await expect(pausa).toBeChecked({ checked: pausar });
    };

    await test.step("1. La dueña marca «Pausar los avisos» y guarda; el panel le dice qué sale y qué caduca (FX-13/1)", async () => {
      await guardarPausa(true);
      for (const parrafo of NOTA_PAUSA) await expect(correos).toContainText(parrafo);
      await expect(pausa).toHaveAccessibleDescription(NOTA_PAUSA.join(" "));
      // Lo que la nota le manda usar está donde dice: Comprobantes, pestaña «Esperando pago».
      await ir(page, "/panel/validacion-pagos?pestana=esperando");
      await expect(page.getByRole("button", { name: "Extender en bloque" })).toBeVisible();
    });

    const contexto = await nuevoContexto(browser);
    const compra = await contexto.newPage();
    // A · una pieza de contado por transferencia, por el checkout.
    const precioA = 640;
    const vA = await crearVariante({ precio: precioA, stock: 3 });
    const emailA = correoSimulacion("t8-contado");
    // B · una preventa de $1,000 (anticipo del 50 %), por el checkout.
    const pv = await crearPreventaProducto({ precio: 1000 });
    const [ficha] = await consultaPg<{ slug: string; fecha: string; finDeMes: string }>(
      `select slug, fecha_estimada_llegada::text as fecha,
              (date_trunc('month', fecha_estimada_llegada) + interval '1 month - 1 day')::date::text as "finDeMes"
         from public.productos where id = $1`,
      [pv.productoId],
    );
    const emailB = correoSimulacion("t8-preventa");
    // C · un pedido cuyo «Recibimos tu pedido» caduca mientras la bandeja está en pausa.
    const vC = await crearVariante({ precio: 280, stock: 3 });
    const C = await pedir([{ variante_id: vC.varianteId, cantidad: 1 }], { extra: ACEPTA });
    const emailC = await emailDe(C.id);
    let numeroA = "";
    let numeroB = "";

    await test.step("2. Con la pausa, la clienta compra de contado y una preventa por el checkout", async () => {
      await llenarCarrito(compra, [{ varianteId: vA.varianteId, precio: precioA }]);
      await (await llenarCheckout(compra, { email: emailA })).click();
      numeroA = await numeroAlConfirmar(compra);
      await carritoConPreventa(compra, pv.varianteId, 1000, ficha.slug, ficha.fecha);
      await (await llenarCheckout(compra, { email: emailB })).click();
      numeroB = await numeroAlConfirmar(compra);
    });
    const A = await pedidoEnBase(numeroA);
    const B = await pedidoEnBase(numeroB);

    await test.step("3. En pausa la ruta no saca nada: todo espera vivo, también lo que ya caducó", async () => {
      // La pausa duró más de 24 horas para C: su «Recibimos tu pedido» ya caducó.
      await consultaPg(
        "update public.avisos set caduca_en = now() - interval '1 minute' where pedido_id = $1 and tipo = 'pedido_recibido'",
        [C.id],
      );
      expect(await procesar(request)).toEqual({ ok: true, enviados: 0, fallidos: 0 });
      for (const p of [A, B, { id: C.id }])
        for (const tipo of ["pedido_recibido", "tienda_pedido_nuevo"])
          expect(await avisosDe(p.id, tipo), `${tipo} espera sin tomar`).toEqual([
            expect.objectContaining({ enviado: false, descartado: false, ultimo_error: null, intentos: 0, tomado: false }),
          ]);
      for (const para of [emailA, emailB, emailC, TIENDA]) expect(await correosPara(para)).toEqual([]);
    });

    await test.step("4. En pausa, el código que pide la clienta sí le llega", async () => {
      const otra = await contexto.newPage();
      await ir(otra, `/pedido/recuperar?numero=${numeroA}`);
      await expect(otra.getByLabel("Número de pedido")).toHaveValue(numeroA);
      await otra.getByLabel("Correo de tu pedido").fill(emailA);
      await otra.getByRole("button", { name: "Enviarme un código" }).click();
      await expect(
        otra.getByRole("status").filter({ hasText: "Si los datos coinciden, te enviamos un código a tu correo." }),
      ).toBeVisible();
      expect(await esperarCorreo(emailA, `Tu código para ver tu pedido ${numeroA}`)).toMatch(/Tu código es: \d{6}/);
      await otra.close();
    });

    await test.step("5. La dueña quita la pausa (FX-13/3)", async () => {
      await descartarAjenos([A.id, B.id, C.id]);
      await guardarPausa(false);
    });

    await test.step("6. Sale «Recibimos tu pedido» con los datos bancarios, el plazo y «Ver mi pedido», y «Pedido nuevo» a la tienda", async () => {
      const [banco] = await consultaPg<{ titular: string; banco: string; clabe: string }>(
        "select valor->>'titular' as titular, valor->>'banco' as banco, valor->>'clabe' as clabe from public.configuracion where clave = 'datos_bancarios'",
      );
      const [pago] = await consultaPg<{ vence_en: Date }>("select vence_en from public.pagos where id = $1", [A.pagoId]);
      const texto = await correoDeLaBandeja(request, emailA, `Recibimos tu pedido ${numeroA}`);
      expect(texto).toContain(`Tu pedido ${numeroA} quedó registrado.`);
      expect(texto).toContain(
        `Paga ${mxn(A.total)} a: ${banco.titular} · ${banco.banco} · CLABE ${banco.clabe}. Paga solo a esta cuenta: nunca te pediremos que pagues a otra.`,
      );
      expect(texto).toContain(
        `Tienes 48 horas para enviarnos tu comprobante: súbelo en «Mi pedido» antes del ${enCentro(pago.vence_en)}. Te lo recordamos 24 horas antes.`,
      );
      const tienda = await correoDeLaBandeja(request, TIENDA, `Pedido nuevo ${numeroA} · ${mxn(A.total)}`);
      expect(tienda).toContain(`Pedido ${numeroA} por ${mxn(A.total)}.`);
      expect(tienda).toContain("Forma de pago: Transferencia manual.");
      expect(tienda).toMatch(new RegExp(`Abrir en el panel: https?://\\S+/panel/pedidos/${A.id}`));

      await test.step("FX-01/2 · la clienta abre «Ver mi pedido» desde el correo, en otro dispositivo, y aterriza en su pedido", async () => {
        const otro = await nuevoContexto(browser);
        try {
          const enlace = await otro.newPage();
          await enlace.goto(enlaceDelCorreo(texto));
          await expect(enlace).toHaveURL(new RegExp(`/pedido/${numeroA}$`));
          await expect(enlace.getByRole("heading", { level: 1, name: `Pedido #${numeroA}` })).toBeVisible();
        } finally {
          await otro.close();
        }
      });
    });

    await test.step("7. PV-03/8 · la preventa: «Recibimos tu pedido» con el anticipo, el saldo y la fecha estimada, y «Pedido nuevo»", async () => {
      expect(B).toMatchObject({ subtotal: 1000, estado: "pendiente_pago" });
      const texto = await correoDeLaBandeja(request, emailB, `Recibimos tu pedido ${numeroB}`);
      expect(texto).toContain(
        `Tu preventa: hoy pagas el anticipo de ${mxn(500)} y, cuando llegue, pagarás tu saldo de ${mxn(500)}. Apartamos tu pieza al verificar tu anticipo.`,
      );
      expect(texto).toContain(
        `Fecha estimada: ${enUtc(ficha.fecha, { month: "long", year: "numeric" })} (contamos los 90 días desde el ${enUtc(ficha.finDeMes, { day: "numeric", month: "long", year: "numeric" })}).`,
      );
      // Hoy transfiere el anticipo y el envío.
      expect(texto).toMatch(new RegExp(`Paga ${mxn(500 + B.envio).replace(/[$.]/g, "\\$&")} a: `));
      expect(enlaceDelCorreo(texto)).toMatch(/^\/p\/skp_/);
      const tienda = await correoDeLaBandeja(request, TIENDA, `Pedido nuevo ${numeroB} · ${mxn(B.total)}`);
      expect(tienda).toContain(`Pedido ${numeroB} por ${mxn(B.total)}.`);
    });

    await test.step("8. Lo que caducó en la pausa se descarta sin salir; lo vigente de ese pedido sí sale", async () => {
      await correoDeLaBandeja(request, TIENDA, `Pedido nuevo ${C.numero} · ${mxn(Number((await pedidoEnBase(C.numero)).total))}`);
      expect(await avisosDe(C.id, "pedido_recibido")).toEqual([
        expect.objectContaining({ enviado: false, descartado: true, ultimo_error: "caducado", intentos: 0 }),
      ]);
      expect(await cuantos(emailC, `Recibimos tu pedido ${C.numero}`)).toBe(0);
      // Cada correo salió una sola vez.
      for (const [id, tipo] of [
        [A.id, "pedido_recibido"],
        [A.id, "tienda_pedido_nuevo"],
        [B.id, "pedido_recibido"],
        [B.id, "tienda_pedido_nuevo"],
      ])
        expect(await avisosDe(id, tipo)).toEqual([expect.objectContaining({ enviado: true, intentos: 1 })]);
      expect(await cuantos(emailA, `Recibimos tu pedido ${numeroA}`)).toBe(1);
      expect(await cuantos(emailB, `Recibimos tu pedido ${numeroB}`)).toBe(1);
    });
    await contexto.close();
  });

  test("FX-13/3 · preventa en pausa: el plazo del saldo arranca con el «¡Llegó!» que esperaba; si caducó no arranca y el panel ofrece «Ya le avisé»; sin recordatorio ni gracia, el plazo se recorre, y si la pausa sigue, a la tercera se cancela sin pena", async ({
    page,
    request,
  }) => {
    test.setTimeout(360_000);
    await bandeja(true);
    /** Una preventa de $1,000 apartada (anticipo de $500 verificado), en su propio producto, con su pieza ya en la tienda. */
    const apartada = async () => {
      const pv = await crearPreventaProducto({ precio: 1000, stock: 1 });
      const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }], { extra: ACEPTA_PREVENTA });
      await verificar(jefa, p);
      return { ...p, email: await emailDe(p.id) };
    };
    const p1 = await apartada();
    const p2 = await apartada();
    const p3 = await apartada();
    // P4 · como P3, pero la pausa sigue: sus plazos nuevos vencen también sin avisos.
    const p4 = await apartada();
    const propios = [p1.id, p2.id, p3.id, p4.id];
    await descartarPendientes(propios);
    const saldoDe = async (pedidoId: string) =>
      (
        await consultaPg<{ id: string; vence_en: Date | null }>(
          "select id, vence_en from public.pagos where pedido_id = $1 and concepto = 'saldo'",
          [pedidoId],
        )
      )[0];

    await test.step("1. Con la bandeja en pausa la dueña registra la llegada: el plazo de nadie arranca todavía", async () => {
      for (const p of [p1, p2, p3, p4]) {
        const r = await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id });
        expect(r.error, r.error?.message).toBeNull();
        expect((await saldoDe(p.id)).vence_en, "el plazo arranca con el correo «¡Llegó!»").toBeNull();
        expect(await avisosDe(p.id, "preventa_llego")).toEqual([
          expect.objectContaining({ enviado: false, descartado: false, intentos: 0 }),
        ]);
      }
    });
    const s1 = await saldoDe(p1.id);
    const s3 = await saldoDe(p3.id);
    // P1 · la pausa duró 3 días: su «¡Llegó!» sigue vigente (caduca a los 7 días de la llegada).
    await consultaPg("update public.pedidos set preventa_lista_en = now() - interval '3 days' where id = $1", [p1.id]);
    await consultaPg(
      "update public.avisos set caduca_en = now() + interval '4 days' where pedido_id = $1 and tipo = 'preventa_llego'",
      [p1.id],
    );
    // P2 · la pausa duró más de 7 días: su «¡Llegó!» caducó.
    await consultaPg("update public.pedidos set preventa_lista_en = now() - interval '8 days' where id = $1", [p2.id]);
    await consultaPg(
      "update public.avisos set caduca_en = now() - interval '1 day' where pedido_id = $1 and tipo = 'preventa_llego'",
      [p2.id],
    );
    // P3 y P4 · el «¡Llegó!» salió antes de la pausa y su plazo terminó hace 4 días (ya pasó la gracia);
    // el recordatorio y la gracia caducaron en la pausa. Con la pena aceptada (L2, «retener»).
    const s4 = await saldoDe(p4.id);
    for (const [p, s] of [
      [p3, s3],
      [p4, s4],
    ] as const) {
      await vencerSaldo(s.id, 4);
      await entregarAvisosSaldo(p.id, s.id);
      await consultaPg(
        `update public.avisos set enviado_en = null, descartado_en = now(), ultimo_error = 'caducado'
          where pedido_id = $1 and tipo in ('recordatorio_liquidar', 'gracia_liquidar')`,
        [p.id],
      );
      await fijarRegla(p.id, { regla: "retener", acepto: true, version: await terminosConL2() });
    }

    let nuevo: Date = new Date(0);
    await test.step("2. En pausa vence P3 por la ruta del cron: sin recordatorio ni gracia no se cobra la pena, se recorre el plazo", async () => {
      const r = await request.get("/api/cron/vencer-anticipos", { headers: CRON, timeout: 60_000 });
      expect(r.status(), await r.text()).toBe(200);
      const [x] = await consultaPg<{ estado: string; vence: Date; esperado: Date; error: string }>(
        `select pe.estado::text as estado, g.vence_en as vence,
                public._fin_de_dia(i.creado_en + interval '48 hours') as esperado, i.error
           from public.pedidos pe
           join public.pagos g on g.id = $2
           join public.procesos_incidencias i on i.pedido_id = pe.id and i.proceso = 'vencer_anticipos_preventa'
          where pe.id = $1`,
        [p3.id, s3.id],
      );
      expect(x.estado).toBe("preventa_anticipo");
      expect(x.error).toBe(`AVISO_NO_ENTREGADO:recordatorio_liquidar,gracia_liquidar:${s3.id}`);
      expect(x.vence.getTime()).toBe(x.esperado.getTime());
      nuevo = x.vence;
      // El recordatorio del plazo nuevo sale 48 h antes y caduca al vencer; la gracia, al vencer.
      const avisos = await consultaPg<{ tipo: string; vivo: boolean; desde: Date; caduca: Date }>(
        `select tipo, enviado_en is null and descartado_en is null as vivo, enviar_desde as desde, caduca_en as caduca
           from public.avisos where pedido_id = $1 and clave_idem in ($2, $3) order by tipo desc`,
        [p3.id, `rec:${s3.id}:${Math.round(nuevo.getTime() / 1000)}`, `gracia:${s3.id}:r1`],
      );
      expect(avisos.map((a) => [a.tipo, a.vivo])).toEqual([
        ["recordatorio_liquidar", true],
        ["gracia_liquidar", true],
      ]);
      expect(avisos[0].caduca.getTime()).toBe(nuevo.getTime());
      expect(avisos[0].desde.getTime()).toBe(nuevo.getTime() - 48 * 3_600_000);
      expect(avisos[1].desde.getTime()).toBe(nuevo.getTime());
    });

    await test.step("2b. Si la pausa sigue, el plazo de P4 se recorre otra vez y al tercer vencimiento se cancela sin pena: lo que pagó queda como saldo a favor que no caduca (T&C 6.9)", async () => {
      const recorridos = async () =>
        (
          await consultaPg<{ n: number }>(
            `select count(*)::int as n from public.procesos_incidencias
              where pedido_id = $1 and proceso = 'vencer_anticipos_preventa' and error like 'AVISO_NO_ENTREGADO:%'`,
            [p4.id],
          )
        )[0].n;
      const pedido4 = async () =>
        (
          await consultaPg<{ estado: string; origen: string | null; envio: number }>(
            `select estado::text as estado, cancelado_origen::text as origen, envio_costo::float8 as envio
               from public.pedidos where id = $1`,
            [p4.id],
          )
        )[0];
      /** El plazo nuevo también vence en la pausa (su recordatorio y su gracia no salen) y corre el cron. */
      const venceOtraVez = async () => {
        await vencerSaldo(s4.id, 4);
        const r = await request.get("/api/cron/vencer-anticipos", { headers: CRON, timeout: 60_000 });
        expect(r.status(), await r.text()).toBe(200);
      };
      // El primer vencimiento corrió en el paso 2, con el de P3.
      expect(await recorridos()).toBe(1);
      await venceOtraVez();
      expect(await recorridos()).toBe(2);
      expect((await pedido4()).estado).toBe("preventa_anticipo");
      await venceOtraVez();
      expect(await recorridos(), "a la tercera ya no se recorre").toBe(2);
      const pe = await pedido4();
      expect(pe).toMatchObject({ estado: "cancelado", origen: "preventa_vencida" });
      // Sin pena: el anticipo y el envío (ya no queda nada por mandarle) como saldo a favor que no caduca.
      // Compró sin cuenta: el saldo espera a que lo pase a su cuenta desde «Mi pedido» (T&C 11.4).
      expect(
        await consultaPg(
          `select causa::text as causa, estado::text as estado, opcion_elegida::text as opcion, sin_caducidad,
                  monto_credito::float8 as monto
             from public.compensaciones where pedido_id = $1 and estado not in ('cancelada', 'sin_efecto')`,
          [p4.id],
        ),
      ).toEqual([
        {
          causa: "no_liquidado",
          estado: "credito_pendiente_cuenta",
          opcion: "credito",
          sin_caducidad: true,
          monto: 500 + pe.envio,
        },
      ]);
    });

    await descartarAjenos(propios);
    await bandeja(false);
    await test.step("3. Al quitar la pausa sale el «¡Llegó!» de P1: su plazo son 7 días desde el correo, no desde la llegada", async () => {
      const texto = await correoDeLaBandeja(request, p1.email, "¡Llegó tu preventa!");
      const [x] = await consultaPg<{ vence: Date; desdeCorreo: Date; desdeLlegada: Date }>(
        `select g.vence_en as vence, public._fin_de_dia(a.enviado_en + interval '7 days') as "desdeCorreo",
                public._fin_de_dia(pe.preventa_lista_en + interval '7 days') as "desdeLlegada"
           from public.pagos g join public.pedidos pe on pe.id = g.pedido_id
           join public.avisos a on a.pedido_id = pe.id and a.tipo = 'preventa_llego'
          where g.id = $1`,
        [s1.id],
      );
      expect(x.vence.getTime()).toBe(x.desdeCorreo.getTime());
      expect(x.vence.getTime()).toBeGreaterThan(x.desdeLlegada.getTime());
      expect(texto).toContain(`Paga tu saldo de ${mxn(500)} antes del ${fin(x.vence)}.`);
      expect(texto).toContain(`tienes 3 días de gracia, hasta el ${fin(new Date(x.vence.getTime() + 3 * 86_400_000))}.`);
    });

    await test.step("4. El «¡Llegó!» de P2 caducó: se descarta sin salir, su plazo no arranca y «Esperando pago» ofrece «Ya le avisé»", async () => {
      await procesarHasta(request, async () => (await avisosDe(p2.id, "preventa_llego"))[0].descartado);
      expect(await avisosDe(p2.id, "preventa_llego")).toEqual([
        expect.objectContaining({ enviado: false, descartado: true, ultimo_error: "caducado", intentos: 0 }),
      ]);
      expect((await saldoDe(p2.id)).vence_en).toBeNull();
      expect(await cuantos(p2.email, "¡Llegó tu preventa!")).toBe(0);
      await ir(page, `/panel/validacion-pagos?pestana=esperando&pedido=${p2.id}`);
      const tarjeta = tarjetaDe(page, p2.numero);
      await expect(tarjeta.getByText(/Esperando aviso/)).toBeVisible();
      await expect(tarjeta.getByRole("button", { name: "Ya le avisé" })).toBeVisible();
    });

    await test.step("5. Llegada su hora, a P3 le sale el recordatorio con el plazo recorrido", async () => {
      await consultaPg(
        "update public.avisos set enviar_desde = now() where pedido_id = $1 and clave_idem = $2",
        [p3.id, `rec:${s3.id}:${Math.round(nuevo.getTime() / 1000)}`],
      );
      const texto = await correoDeLaBandeja(request, p3.email, `Te quedan 2 días para pagar tu saldo · ${p3.numero}`);
      expect(texto).toContain(`Te quedan 2 días para pagar tu saldo de ${mxn(500)} (vence el ${fin(nuevo)}).`);
    });
  });

  test("P7/12 · la ronda de comprobantes: «Comprobante por revisar» a la tienda, «Recibimos tu comprobante», «Verificamos tu pago» y «Necesitamos otro comprobante»", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    await bandeja(true);
    const v = await crearVariante({ precio: 530, stock: 4 });
    const A: PedidoCreado = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA });
    const B: PedidoCreado = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA });
    pagos.push(A.pagoId, B.pagoId);
    // Este caso es la ronda: lo de la compra ya se probó arriba.
    await descartarPendientes([A.id, B.id]);
    const emailA = await emailDe(A.id);
    const emailB = await emailDe(B.id);
    const MOTIVO = "La imagen no se lee.";

    const contexto = await nuevoContexto(browser);
    try {
      await test.step("1. Con la bandeja en pausa, cada clienta sube su comprobante en «Mi pedido»", async () => {
        for (const p of [A, B]) {
          const clienta = await contexto.newPage();
          await clienta.goto(`/p/${p.respuesta.token as string}`);
          await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
          await subirComprobante(clienta);
          await clienta.close();
        }
      });
      await test.step("2. La dueña aprueba el de A y rechaza el de B en «Comprobantes»", async () => {
        await ir(page, `/panel/validacion-pagos?pedido=${A.id}`);
        await aprobarEnTarjeta(tarjetaDe(page, A.numero));
        await ir(page, `/panel/validacion-pagos?pedido=${B.id}`);
        await rechazarEnTarjeta(tarjetaDe(page, B.numero), MOTIVO);
        await expect
          .poll(async () =>
            (
              await consultaPg<{ estado: string }>(
                "select estado::text as estado from public.pedidos where id = any($1::uuid[]) order by numero",
                [[A.id, B.id]],
              )
            ).map((f) => f.estado),
          )
          .toEqual(["pagado", "pendiente_pago"]);
      });
    } finally {
      await contexto.close();
    }

    await descartarAjenos([A.id, B.id]);
    await bandeja(false);
    await test.step("3. Al abrir la bandeja: a la tienda, «Comprobante por revisar» de cada uno", async () => {
      for (const p of [A, B]) {
        const texto = await correoDeLaBandeja(request, TIENDA, `Comprobante por revisar · ${p.numero}`);
        expect(texto).toContain(
          `El pedido ${p.numero} tiene un comprobante nuevo. Mientras está en revisión, el pedido no vence.`,
        );
      }
    });
    await test.step("4. A cada clienta, «Recibimos tu comprobante»", async () => {
      for (const email of [emailA, emailB]) {
        const numero = email === emailA ? A.numero : B.numero;
        const texto = await correoDeLaBandeja(request, email, `Recibimos tu comprobante · ${numero}`);
        expect(texto).toContain("Te avisamos por correo en cuanto verifiquemos tu pago.");
      }
    });
    await test.step("5. A A, «Verificamos tu pago»", async () => {
      const texto = await correoDeLaBandeja(request, emailA, `Verificamos tu pago · ${A.numero}`);
      expect(texto).toContain("Tu pedido ya está pagado y lo estamos preparando.");
    });
    await test.step("6. A B, «Necesitamos otro comprobante» con el motivo y el plazo nuevo", async () => {
      const [pago] = await consultaPg<{ vence_en: Date }>("select vence_en from public.pagos where id = $1", [B.pagoId]);
      const texto = await correoDeLaBandeja(request, emailB, `Necesitamos otro comprobante · ${B.numero}`);
      expect(texto).toContain(`No pudimos aceptar tu comprobante: ${MOTIVO}`);
      expect(texto).toContain(`Sube otro antes del ${enCentro(pago.vence_en)}. Te quedan 2 intentos.`);
      // Cada aviso de la ronda salió una sola vez.
      for (const [id, tipo] of [
        [A.id, "tienda_comprobante"],
        [A.id, "comprobante_recibido"],
        [A.id, "pago_verificado"],
        [B.id, "tienda_comprobante"],
        [B.id, "comprobante_recibido"],
        [B.id, "comprobante_rechazado"],
      ])
        expect(await avisosDe(id, tipo), `${tipo}`).toEqual([expect.objectContaining({ enviado: true })]);
    });
  });

  test("P18/11 · la bandeja reintenta lo que falla, lo descarta al octavo intento y no manda lo caducado", async ({ request }) => {
    test.setTimeout(240_000);
    await bandeja(true);
    // Una dirección que el proveedor rechaza (Mailpit responde 400; Resend, 422): el envío falla siempre.
    const malo = `${MARCA}-sin..correo@saskesita.test`;
    const v = await crearVariante({ precio: 310, stock: 4 });
    const F = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { email: malo, extra: ACEPTA });
    const C = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA });
    const emailC = await emailDe(C.id);
    const [{ id: avisoF }] = await avisosDe(F.id, "pedido_recibido");
    await consultaPg(
      "update public.avisos set caduca_en = now() - interval '1 minute' where pedido_id = $1 and tipo = 'pedido_recibido'",
      [C.id],
    );
    const [{ id: avisoC }] = await avisosDe(C.id, "pedido_recibido");
    const programado = async () =>
      (
        await consultaPg<{ minutos: number }>(
          "select round(extract(epoch from enviar_desde - now()) / 60)::int as minutos from public.avisos where id = $1",
          [avisoF],
        )
      )[0].minutos;
    await descartarAjenos([F.id, C.id]);
    await bandeja(false);

    await test.step("1. El primer envío falla: queda para reintentar en 10 minutos, sin salir", async () => {
      await procesarHasta(request, async () => (await avisosDe(F.id, "pedido_recibido"))[0].intentos === 1);
      expect(await avisosDe(F.id, "pedido_recibido")).toEqual([
        { id: avisoF, enviado: false, descartado: false, ultimo_error: "http_400", intentos: 1, tomado: false },
      ]);
      expect(await programado()).toBe(10);
      expect(await correosPara(malo)).toEqual([]);
    });

    await test.step("2. Pasados los 10 minutos lo vuelve a intentar y lo deja para dentro de 20", async () => {
      await consultaPg("update public.avisos set enviar_desde = now() where id = $1", [avisoF]);
      await procesarHasta(request, async () => (await avisosDe(F.id, "pedido_recibido"))[0].intentos === 2);
      expect(await avisosDe(F.id, "pedido_recibido")).toEqual([
        expect.objectContaining({ enviado: false, descartado: false, ultimo_error: "http_400", tomado: false }),
      ]);
      expect(await programado()).toBe(20);
    });

    await test.step("3. Al octavo intento lo descarta y deja sin efecto el enlace que le iba a mandar", async () => {
      await consultaPg("update public.avisos set intentos = 7, enviar_desde = now() where id = $1", [avisoF]);
      await procesarHasta(request, async () => (await avisosDe(F.id, "pedido_recibido"))[0].descartado);
      expect(await avisosDe(F.id, "pedido_recibido")).toEqual([
        { id: avisoF, enviado: false, descartado: true, ultimo_error: "http_400", intentos: 8, tomado: true },
      ]);
      const [accesos] = await consultaPg<{ todos: number; vivos: number }>(
        `select count(*)::int as todos, count(*) filter (where revocado_en is null and expira_en > now())::int as vivos
           from public.pedido_accesos where aviso_id = $1`,
        [avisoF],
      );
      expect(accesos.todos).toBeGreaterThan(0);
      expect(accesos.vivos).toBe(0);
      expect(await correosPara(malo)).toEqual([]);
    });

    await test.step("4. Lo caducado se descarta sin intentarlo; lo vigente del mismo pedido sale", async () => {
      await procesarHasta(request, async () => (await avisosDe(C.id, "pedido_recibido"))[0].descartado);
      expect(await avisosDe(C.id, "pedido_recibido")).toEqual([
        { id: avisoC, enviado: false, descartado: true, ultimo_error: "caducado", intentos: 0, tomado: false },
      ]);
      const [{ total }] = await consultaPg<{ total: number }>("select total::float8 as total from public.pedidos where id = $1", [C.id]);
      await correoDeLaBandeja(request, TIENDA, `Pedido nuevo ${C.numero} · ${mxn(total)}`);
      expect(await cuantos(emailC, `Recibimos tu pedido ${C.numero}`)).toBe(0);
    });
  });

  test.describe("con el correo de contacto de la prueba", () => {
    // Cambia el correo de contacto (configuración global) mientras corre: ninguna otra prueba a la vez.
    test.use({ configGlobal: "exclusivo" });

    test("P9/7 y PANT-API/5 · el correo diario de stock bajo sale por /api/cron/stock-bajo al correo de contacto, también con la bandeja en pausa", async ({
      request,
    }) => {
      test.setTimeout(120_000);
      await bandeja(true);
      const contacto = `${MARCA}-contacto@saskesita.test`;
      const [{ valor }] = await consultaPg<{ valor: unknown }>("select valor from public.configuracion where clave = 'contacto'");
      try {
        await consultaPg(
          "update public.configuracion set valor = valor || jsonb_build_object('email', $1::text) where clave = 'contacto'",
          [contacto],
        );
        await revalidarConfig();
        const v = await crearVariante({ precio: 150, stock: 1 });
        const [{ nombre }] = await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [
          v.productoId,
        ]);
        const r = await request.get("/api/cron/stock-bajo", { headers: CRON });
        expect(r.status(), await r.text()).toBe(200);
        // Las mismas variantes que lee la ruta (productos_stock_bajo con el umbral de 3).
        const [{ n }] = await consultaPg<{ n: number }>(
          `select count(*)::int as n from public.inventario i
             join public.variantes va on va.id = i.variante_id join public.productos p on p.id = va.producto_id
            where p.estado = 'activo' and va.activo and i.stock_actual - i.stock_reservado <= 3`,
        );
        expect(await r.json()).toEqual({ stock_bajo: n, correo_enviado: true });
        const asunto = `⚠️ Stock bajo: ${n} ${n === 1 ? "producto" : "productos"} · Saskesita`;
        await expect.poll(() => cuantos(contacto, asunto), { timeout: 20_000 }).toBe(1);
        const [correo] = (await correosPara(contacto)).filter((c) => c.Subject === asunto);
        const html = ((await (await fetch(`${urlMailpit()}/api/v1/message/${correo.ID}`)).json()) as { HTML: string }).HTML;
        expect(html).toContain(nombre);
        expect(html).toMatch(/1 pieza\s*</);
        expect(html).toContain("/panel/inventario");
      } finally {
        await consultaPg("update public.configuracion set valor = $1::jsonb where clave = 'contacto'", [JSON.stringify(valor)]);
        await revalidarConfig();
      }
    });
  });
});

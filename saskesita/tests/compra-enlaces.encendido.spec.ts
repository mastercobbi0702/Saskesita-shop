/**
 * B7-bis T4 (área 3 de la matriz, «Compra y pago») con la tienda encendida y los correos a Mailpit:
 *  - F7/6 · la compra contra entrega por la pantalla: «Recibimos tu pedido» llega con el punto, el
 *    apartado, «Pagas $X al recibir, en efectivo», envío gratis y sin datos bancarios.
 *  - F12/5 · un enlace vencido: «Envíame un enlace nuevo al correo de mi pedido» manda uno, y el
 *    del correo abre el pedido.
 *  - F12/6 · «Seguridad del enlace»: «¿Compartiste este enlace? Genera uno nuevo» deja sin efecto el
 *    viejo y manda otro; «Cerrar en este dispositivo» lo revoca y olvida el pedido en ese navegador.
 * Cada aviso sale de la bandeja real por la ruta real (/api/avisos/procesar con la clave del cron,
 * lo que hace pg_net cada 5 minutos) y se lee del Mailpit de la pila (playwright.config.ts pone
 * CORREO_PRUEBA_MAILPIT con PRUEBA_ENCENDIDO=1 y sin clave de Resend). La bandeja está abierta solo
 * mientras corre cada prueba (encenderTienda la deja en pausa).
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/compra-enlaces.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { borrarCorreosPara, esperarCorreo } from "./helpers/mailpit";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { cerrarBandeja, correoSimulacion, llenarCarrito, llenarCheckout, mxn, numeroAlConfirmar } from "./helpers/simulacion";

const LISTO = "Listo: te enviamos un enlace nuevo al correo de tu pedido. Este enlace ya no funciona.";

/** La fecha y hora como las escribe el correo (`fechaHora`), armada aquí con Intl. */
const enCentro = (instante: Date | string) =>
  `${new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(instante))} (hora del Centro)`;

const abrirBandeja = () =>
  consultaPg(`update public.configuracion set valor = valor || '{"pausado": false}'::jsonb where clave = 'avisos'`);

/**
 * Lo que hace pg_net cada 5 minutos: saca de la bandeja (hasta 20 por vuelta) hasta que el correo
 * `asunto` llega a `para`. Devuelve su texto.
 */
async function correoDeLaBandeja(request: APIRequestContext, para: string, asunto: string): Promise<string> {
  let texto = "";
  await expect
    .poll(
      async () => {
        const r = await request.post("/api/avisos/procesar", {
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        });
        expect(r.status()).toBe(200);
        texto = await esperarCorreo(para, asunto, 2_000).catch(() => "");
        return texto !== "";
      },
      { timeout: 60_000, intervals: [1_000] },
    )
    .toBe(true);
  return texto;
}

/** El enlace «Ver mi pedido» del correo, como ruta del servidor de la prueba. */
function enlaceDelCorreo(texto: string): string {
  const url = texto.match(/Ver mi pedido: (https?:\/\/\S+\/p\/skp_\S+)/)?.[1];
  expect(url, "el correo trae el enlace a «Mi pedido»").toBeTruthy();
  return new URL(url!).pathname;
}

const avisosDe = (pedidoId: string, tipo: string) =>
  consultaPg<{ enviado: boolean }>(
    "select enviado_en is not null as enviado from public.avisos where pedido_id = $1 and tipo = $2 order by id",
    [pedidoId, tipo],
  );

const accesosVivos = async (pedidoId: string) =>
  (
    await consultaPg<{ n: number }>(
      "select count(*)::int as n from public.pedido_accesos where pedido_id = $1 and revocado_en is null and expira_en > now()",
      [pedidoId],
    )
  )[0].n;

/** El enlace `/p/<token>` sigue abriendo el pedido (ni vencido ni revocado). */
const vivo = async (ruta: string) =>
  (
    await consultaPg<{ vivo: boolean }>(
      "select revocado_en is null and expira_en > now() as vivo from public.pedido_accesos where token_hash = public._hash($1)",
      [ruta.replace(/^\/p\//, "")],
    )
  )[0]?.vivo ?? false;

async function comoClienta(page: Page): Promise<void> {
  await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  await page.addInitScript(() => {
    try {
      localStorage.setItem("saskesita_cookies_v1", "1");
    } catch {
      /* sin storage */
    }
  });
}

test.describe("E2E · correos y enlaces de la compra con la tienda encendida (B7-bis T4)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  // Nunca correos reales: sin `RESEND_API_KEY=` (vacía) en la orden, el servidor de prueba tomaría
  // la clave del .env.local y la bandeja abierta mandaría correos de verdad.
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await cerrarBandeja();
    await apagarTienda();
    await limpiarTodo();
  });
  test.beforeEach(async ({ page }) => {
    await comoClienta(page);
  });
  test.afterEach(async () => {
    await cerrarBandeja();
  });

  test("contra entrega por la pantalla: «Recibimos tu pedido» dice el punto, el apartado y «Pagas $X al recibir» (F7/6)", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const precio = 850;
    const v = await crearVariante({ precio, stock: 3 });
    const email = correoSimulacion("contraentrega-correo");
    await borrarCorreosPara(email);
    await llenarCarrito(page, [{ varianteId: v.varianteId, precio }]);
    const boton = await llenarCheckout(page, { email });
    await page.getByRole("radio", { name: /Pago contra entrega/ }).check({ force: true });
    await page.getByLabel("Punto de entrega").selectOption("Zócalo de Acapulco");
    await boton.click();
    const numero = await numeroAlConfirmar(page);
    const [p] = await consultaPg<{ id: string; vence_en: Date }>(
      "select p.id, g.vence_en from public.pedidos p join public.pagos g on g.pedido_id = p.id where p.numero = $1",
      [numero],
    );

    await abrirBandeja();
    const texto = await correoDeLaBandeja(request, email, `Recibimos tu pedido ${numero}`);
    // Borrador legal §4.6, «Contra entrega».
    expect(texto).toContain(
      `Apartado hasta el ${enCentro(p.vence_en)} · Punto: Zócalo de Acapulco · Pagas ${mxn(precio)} al recibir, en efectivo. Te escribimos por WhatsApp para acordar la entrega.`,
    );
    expect(texto).toContain("Envío: Gratis");
    expect(texto).toContain(`Total: ${mxn(precio)}`);
    expect(texto).toContain(`Pagas al recibir, en efectivo: ${mxn(precio)}`);
    expect(texto).not.toContain("A pagar ahora");
    expect(texto).not.toContain("CLABE");
    expect(texto).not.toMatch(/sube\w* (tu|el) comprobante/i);
    expect(texto).toContain("Entrega en Acapulco: de 1 a 3 días hábiles.");
    expect(enlaceDelCorreo(texto)).toMatch(/^\/p\/skp_/);
    expect(await avisosDe(p.id, "pedido_recibido")).toEqual([{ enviado: true }]);
  });

  test("enlace vencido: «Envíame un enlace nuevo al correo de mi pedido» manda uno y ese abre el pedido (F12/5)", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const p = await pedidoConToken();
    await borrarCorreosPara(p.email);
    await consultaPg(
      "update public.pedido_accesos set expira_en = now() - interval '1 minute' where token_hash = public._hash($1)",
      [p.token],
    );

    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(/\/pedido\/recuperar\?motivo=vencido$/);
    await expect(page.getByText("Tu enlace ya no funciona: venció o lo reemplazaste por uno nuevo.")).toBeVisible();
    await page.getByRole("button", { name: "Envíame un enlace nuevo al correo de mi pedido" }).click();
    const enmascarado = `${p.email.slice(0, 2)}***@${p.email.split("@")[1]}`;
    await expect(
      page.getByRole("status").filter({ hasText: `Listo: te enviamos un enlace nuevo a ${enmascarado}.` }),
    ).toBeVisible();
    expect(await avisosDe(p.id, "enlace_pedido")).toEqual([{ enviado: false }]);

    await abrirBandeja();
    const texto = await correoDeLaBandeja(request, p.email, `Tu enlace a «Mi pedido» · ${p.numero}`);
    expect(texto).toContain("Con este enlace ves tu pedido, subes comprobantes y eliges opciones. Vale 30 días.");
    await page.goto(enlaceDelCorreo(texto));
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    await expect(page.getByRole("heading", { level: 1, name: `Pedido #${p.numero}` })).toBeVisible();

    // La cookie corta del enlace vencido ya se usó: /pedido/recuperar ya no ofrece otro.
    await page.goto("/pedido/recuperar");
    await expect(page.getByRole("button", { name: "Envíame un enlace nuevo al correo de mi pedido" })).toHaveCount(0);
  });

  test("«Seguridad del enlace»: «Genera uno nuevo» deja sin efecto el viejo y manda otro; «Cerrar en este dispositivo» lo olvida (F12/6)", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const p = await pedidoConToken();
    await borrarCorreosPara(p.email);
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seguridad = page.getByRole("region", { name: "Seguridad del enlace" });
    await expect(seguridad).toContainText("Este enlace es solo tuyo: no lo compartas.");

    await seguridad.getByRole("button", { name: "¿Compartiste este enlace? Genera uno nuevo" }).click();
    // La acción olvida la cookie y la página del pedido ya no se puede ver: el aviso sale en
    // /pedido/recuperar, con el número precargado. B7-ter T2 ([14]): lo dice el aviso de un solo uso
    // que deja la acción, no la URL.
    await expect(page).toHaveURL(new RegExp(`/pedido/recuperar\\?numero=${p.numero}$`));
    await expect(page.getByRole("status").filter({ hasText: LISTO })).toBeVisible();
    await expect(page.getByLabel("Número de pedido")).toHaveValue(p.numero);
    expect(await accesosVivos(p.id)).toBe(0);
    expect(await avisosDe(p.id, "enlaces_revocados")).toEqual([{ enviado: false }]);
    // Es de un solo uso: al volver a cargar ya no sale; y armar `?motivo=nuevo` tampoco lo muestra.
    await page.reload();
    await expect(page.getByLabel("Número de pedido")).toHaveValue(p.numero);
    await expect(page.getByText(LISTO)).toHaveCount(0);
    await page.goto(`/pedido/recuperar?motivo=nuevo&numero=${p.numero}`);
    await expect(page.getByLabel("Número de pedido")).toHaveValue(p.numero);
    await expect(page.getByText(LISTO)).toHaveCount(0);

    // El viejo ya no abre nada.
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(/\/pedido\/recuperar\?motivo=vencido$/);

    // El nuevo llega al correo y abre el pedido.
    await abrirBandeja();
    const texto = await correoDeLaBandeja(request, p.email, `Tu enlace nuevo a «Mi pedido» · ${p.numero}`);
    expect(texto).toContain("Los enlaces anteriores de tu pedido ya no funcionan. Usa este.");
    const nuevo = enlaceDelCorreo(texto);
    await page.goto(nuevo);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    await expect(page.getByRole("heading", { level: 1, name: `Pedido #${p.numero}` })).toBeVisible();
    expect(await vivo(nuevo)).toBe(true);
    // (La bandeja también mandó «Recibimos tu pedido», con su propio enlace.)
    const vivos = await accesosVivos(p.id);

    // «Cerrar en este dispositivo»: revoca en la base el enlace de este navegador (los de los otros
    // correos siguen sirviendo, legal §12.3) y este navegador ya no abre el pedido.
    await page.getByRole("region", { name: "Seguridad del enlace" }).getByRole("button", { name: "Cerrar en este dispositivo" }).click();
    await expect(page).toHaveURL(/\/pedido\/recuperar$/);
    expect(await vivo(nuevo)).toBe(false);
    expect(await accesosVivos(p.id)).toBe(vivos - 1);
    await page.goto(`/pedido/${p.numero}`);
    await expect(page.getByRole("link", { name: "Recuperar mi enlace" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: `Pedido #${p.numero}` })).toHaveCount(0);
    await page.goto(nuevo);
    await expect(page).toHaveURL(/\/pedido\/recuperar\?motivo=vencido$/);
  });

  test("B7-ter T2 ([13]): con su sesión, «Genera uno nuevo» la deja en su pedido con el «Listo» (no la manda a «Recupera tu pedido»)", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    // Una clienta con cuenta que acaba de comprar: abre su pedido por el enlace del correo, pero la
    // tienda web la reconoce por su sesión (mi_pedido da por_sesion).
    const clienta = await crearUsuario();
    const p = await pedidoConToken({ sb: clienta.sb });
    await consultaPg("update public.pedidos set cliente_id = $2 where id = $1", [p.id, clienta.clienteId]);
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    try {
      await entrarPorPantalla(page, clienta.email, clienta.password);
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const seguridad = page.getByRole("region", { name: "Seguridad del enlace" });
      await seguridad.getByRole("button", { name: "¿Compartiste este enlace? Genera uno nuevo" }).click();
      await expect(seguridad.getByRole("status").filter({ hasText: LISTO })).toBeVisible();
      // Sigue en su pedido, que ve por su sesión: ni «Recupera tu pedido» ni el formulario del código.
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await expect(page.getByRole("heading", { level: 1, name: `Pedido #${p.numero}` })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Recupera tu pedido" })).toHaveCount(0);
      expect(await accesosVivos(p.id)).toBe(0);
      expect(await avisosDe(p.id, "enlaces_revocados")).toEqual([{ enviado: false }]);
      // El enlace viejo ya no sirve, aunque ella lo siga viendo con su sesión.
      expect(await vivo(`/p/${p.token}`)).toBe(false);
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: `Pedido #${p.numero}` })).toBeVisible();
    } finally {
      await contexto.close();
    }
  });
});

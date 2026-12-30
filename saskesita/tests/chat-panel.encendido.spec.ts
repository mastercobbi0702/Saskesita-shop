/**
 * P4·T10 · Diseño 15.2-3 (lo del panel): la dueña y la auxiliar contestan en el panel, con su firma; «Escribirle
 * a la clienta» desde el pedido y desde la ficha; «Mensajes de este pedido»; una foto desde el panel; la bandeja
 * con sus filtros, su orden y su búsqueda; «Marcar como resuelta» y la reapertura; la tarjeta de «Hoy»; el
 * contador del menú; y el almacén sin acceso. Axe en la bandeja y en la conversación (G30). P5·T7 agrega al final
 * de este describe «abrir antes de 15 min evita el correo». Corre con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-panel.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { axeDePagina } from "./helpers/axe";
import { borrarFotosChatDePrueba, sembrarConversacion } from "./helpers/chat";
import {
  adelantarAvisosChat,
  adjuntarEnPanel,
  contestarEnPanel,
  escribeLaClienta,
  filaBandeja,
  mensajesPanel,
} from "./helpers/chat-e2e";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { imagenDeRuido } from "./helpers/imagenes";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, pedidoConToken, type PedidoConToken } from "./helpers/pedido-confiable";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";
import { borrarCorreosPara, correosPara, textoDe } from "./helpers/mailpit";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14).
test.use({ storageState: ESTADO_SESION });

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Una marca de esta corrida, solo letras y dígitos: la búsqueda de la bandeja la encuentra en los nombres. */
const MARCA_BANDEJA = `Zafiro${Date.now().toString(36)}`;
const BUSQUEDA_VACIA = "Ninguna conversación coincide con tu búsqueda.";

const contenido = (page: Page) => page.locator("#contenido");
const menu = (page: Page) => page.getByRole("navigation", { name: "Secciones del panel" });
/** Los renglones de la bandeja, en su orden (las pestañas enlazan a `/panel/mensajes?…`, no a `/panel/mensajes/<id>`). */
const filas = (page: Page) =>
  contenido(page)
    .locator('a[href^="/panel/mensajes/"]')
    .evaluateAll((as) => as.map((a) => a.getAttribute("href")!.slice("/panel/mensajes/".length)));

async function sinViolaciones(page: Page): Promise<void> {
  const axe = await axeDePagina(page, /Panel · Saskesita$/);
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** El personal que no es la dueña: su propio contexto, su IP y su sesión por la pantalla de entrada. */
async function entrar(browser: Browser, u: UsuarioPrueba): Promise<{ contexto: BrowserContext; page: Page }> {
  const contexto = await nuevoContexto(browser);
  const page = await contexto.newPage();
  await entrarPorPantalla(page, u.email, u.password);
  return { contexto, page };
}

/** El nombre (usuarios_admin.nombre) de quien escribió el último mensaje de la tienda en esa conversación. */
async function quienContesto(conversacionId: string): Promise<{ nombre: string; pedidoId: string | null }> {
  const [f] = await consultaPg<{ nombre: string; pedido_id: string | null }>(
    `select ua.nombre, m.pedido_id
       from public.mensajes m join public.usuarios_admin ua on ua.id = m.personal_id
      where m.conversacion_id = $1 and m.autor = 'tienda'
      order by m.id desc limit 1`,
    [conversacionId],
  );
  expect(f?.nombre, "el mensaje de la tienda guarda quién lo escribió").toBeTruthy();
  return { nombre: f.nombre, pedidoId: f.pedido_id };
}

async function marcas(conversacionId: string) {
  const [c] = await consultaPg<{ estado: string; esperando: boolean; sin_leer: boolean }>(
    `select estado, esperando_desde is not null as esperando, tienda_sin_leer_desde is not null as sin_leer
       from public.conversaciones where id = $1`,
    [conversacionId],
  );
  return c;
}

const conversaciones: string[] = [];
let ana: UsuarioPrueba;
let pedidoAna: PedidoConToken;
let conversacionAna = "";
let auxiliar: UsuarioPrueba;
let almacen: UsuarioPrueba;
let fotoPanel = "";
let conversacionBea = "";
let conversacionCami = "";

test.describe("E2E · el chat en el panel con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    ana = await crearUsuario();
    pedidoAna = await pedidoConToken({ sb: ana.sb });
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidas = await consultaPg<{ ruta: string }>(
      "select ruta from public.mensajes_fotos where conversacion_id = any($1::uuid[])",
      [conversaciones],
    );
    await borrarFotosChatDePrueba(subidas.map((f) => f.ruta));
    await limpiarTodo();
  });

  test("1. «Escribirle a la clienta» desde el pedido y desde la ficha abre la misma conversación; la dueña contesta con su firma", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await test.step("desde el pedido: abre la conversación con el pedido marcado", async () => {
      await ir(page, `/panel/pedidos/${pedidoAna.id}`);
      const recuadro = page.getByRole("region", { name: "Mensajes de este pedido" });
      await expect(recuadro.getByText("Todavía no hay mensajes sobre este pedido.")).toBeVisible();
      await recuadro.getByRole("button", { name: "Escribirle a la clienta" }).click();
      await page.waitForURL(new RegExp(`/panel/mensajes/${UUID}\\?pedido=${pedidoAna.id}$`));
      conversacionAna = new URL(page.url()).pathname.slice("/panel/mensajes/".length);
      conversaciones.push(conversacionAna);
      const [c] = await consultaPg<{ cliente_id: string | null; pedido_id: string | null }>(
        "select cliente_id, pedido_id from public.conversaciones where id = $1",
        [conversacionAna],
      );
      // Un pedido de cuenta abre la conversación de la cuenta (diseño 5.5).
      expect(c).toEqual({ cliente_id: ana.clienteId, pedido_id: null });
      await expect(contenido(page).getByRole("combobox", { name: "Sobre el pedido" })).toHaveValue(pedidoAna.id);
      await expect(mensajesPanel(page)).toBeVisible();
    });

    await test.step("contesta: su mensaje sale firmado «Saskesita · contestó <su nombre>» y marcado con el pedido", async () => {
      await contestarEnPanel(page, "¡Hola! Ya vimos tu pedido, sale mañana. (e2e P4)");
      const { nombre, pedidoId } = await quienContesto(conversacionAna);
      expect(pedidoId).toBe(pedidoAna.id);
      await expect(mensajesPanel(page).getByText(`Saskesita · contestó ${nombre}`)).toBeVisible();
      await expect(mensajesPanel(page).getByRole("link", { name: `Sobre el pedido ${pedidoAna.numero}` })).toHaveAttribute(
        "href",
        `/panel/pedidos/${pedidoAna.id}`,
      );
      await sinViolaciones(page);
    });

    await test.step("«Mensajes de este pedido» enseña el mensaje y abre la conversación", async () => {
      await ir(page, `/panel/pedidos/${pedidoAna.id}`);
      const recuadro = page.getByRole("region", { name: "Mensajes de este pedido" });
      const { nombre } = await quienContesto(conversacionAna);
      await expect(recuadro.getByText("¡Hola! Ya vimos tu pedido, sale mañana. (e2e P4)")).toBeVisible();
      await expect(recuadro.getByText(new RegExp(`^Saskesita · contestó ${nombre} · `))).toBeVisible();
      await expect(recuadro.getByRole("link", { name: "Abrir la conversación" })).toHaveAttribute(
        "href",
        `/panel/mensajes/${conversacionAna}?pedido=${pedidoAna.id}`,
      );
      // Revisión de la rama, A5 (D3-8; G30): la región es nueva.
      await sinViolaciones(page);
    });

    await test.step("desde la ficha: la misma conversación, sin pedido marcado", async () => {
      await ir(page, `/panel/clientes/${ana.clienteId}`);
      await contenido(page).getByRole("button", { name: "Escribirle a la clienta" }).click();
      await page.waitForURL((u) => u.pathname === `/panel/mensajes/${conversacionAna}` && u.search === "");
      const [{ n }] = await consultaPg<{ n: number }>(
        "select count(*)::int as n from public.conversaciones where cliente_id = $1",
        [ana.clienteId],
      );
      expect(n, "una cuenta tiene una sola conversación").toBe(1);
    });
  });

  test("2. La auxiliar contesta con su firma y no ve «Ver ficha»; la dueña sí", async ({ browser, page }) => {
    test.setTimeout(120_000);
    const aux = await entrar(browser, auxiliar);
    try {
      await ir(aux.page, `/panel/mensajes/${conversacionAna}`);
      // Diseño 5.4: la auxiliar ve nombre, correo y teléfono; la ficha es solo de la administradora.
      await expect(contenido(aux.page).getByText(ana.email)).toBeVisible();
      await expect(contenido(aux.page).getByRole("link", { name: "Ver ficha" })).toHaveCount(0);
      await contestarEnPanel(aux.page, "Te escribe la auxiliar: ya va en camino. (e2e P4)");
      await expect(mensajesPanel(aux.page).getByText(`Saskesita · contestó QA Admin ${auxiliar.userId.slice(0, 6)}`)).toBeVisible();
      expect((await quienContesto(conversacionAna)).nombre).toBe(`QA Admin ${auxiliar.userId.slice(0, 6)}`);
    } finally {
      await aux.contexto.close();
    }

    await ir(page, `/panel/mensajes/${conversacionAna}`);
    await expect(contenido(page).getByRole("link", { name: "Ver ficha" })).toHaveAttribute(
      "href",
      `/panel/clientes/${ana.clienteId}`,
    );
    await expect(mensajesPanel(page).getByText(`Saskesita · contestó QA Admin ${auxiliar.userId.slice(0, 6)}`)).toBeVisible();
  });

  test("3. La dueña manda solo una foto: se ve por la ruta del panel, abre en grande y la bandeja dice «Foto»", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await ir(page, `/panel/mensajes/${conversacionAna}`);
    const jpeg = await imagenDeRuido(page, 1600, 1200, "image/jpeg", 0.9);
    await adjuntarEnPanel(page, [{ name: "guia.jpg", mimeType: "image/jpeg", buffer: jpeg }]);
    await contenido(page).getByRole("button", { name: "Enviar", exact: true }).click();
    await expect(contenido(page).getByText("Lista", { exact: true })).toHaveCount(0, { timeout: 15_000 });

    const miniatura = mensajesPanel(page).getByRole("img", { name: "Foto 1 de 1" });
    await expect(miniatura).toHaveAttribute("src", new RegExp(`^/panel/mensajes/foto/${UUID}$`));
    await expect
      .poll(() => miniatura.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);

    const [f] = await consultaPg<{ id: string; mime: string; subida_por: string; texto: string; autor: string }>(
      `select f.id, f.mime, f.subida_por, m.texto, m.autor
         from public.mensajes_fotos f join public.mensajes m on m.id = f.mensaje_id
        where f.conversacion_id = $1`,
      [conversacionAna],
    );
    expect(f).toMatchObject({ mime: "image/jpeg", subida_por: "tienda", texto: "", autor: "tienda" });
    fotoPanel = f.id;

    // La ruta del panel firma con la sesión: 302 a la URL firmada, sin caché (diseño 8).
    const r = await page.request.get(`/panel/mensajes/foto/${fotoPanel}`, { maxRedirects: 0 });
    expect(r.status()).toBe(302);
    expect(r.headers()["cache-control"]).toBe("no-store");
    expect(r.headers().location).toContain("/storage/v1/object/sign/mensajes/");

    await mensajesPanel(page).getByRole("button", { name: "Foto 1 de 1" }).click();
    const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
    await expect(visor).toBeVisible();
    await expect
      .poll(() => visor.getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
      .toBeGreaterThan(0);
    await sinViolaciones(page);
    await page.keyboard.press("Escape");
    await expect(visor).toBeHidden();

    // Por su correo: en «Todas» van primero las que esperan, y la base compartida puede tener más de 25.
    await ir(page, `/panel/mensajes?q=${encodeURIComponent(ana.email)}`);
    const fila = filaBandeja(page, conversacionAna);
    await expect(fila).toHaveCount(1);
    await expect(fila).toContainText("Foto");
  });

  test("4. El almacén no tiene «Mensajes»: ni en el menú, ni la bandeja, ni la conversación, ni la foto", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const alm = await entrar(browser, almacen);
    try {
      await ir(alm.page, "/panel");
      await expect(menu(alm.page).getByRole("link", { name: /^Mensajes/ })).toHaveCount(0);
      await alm.page.goto("/panel/mensajes");
      await alm.page.waitForURL((u) => u.pathname === "/panel");
      await alm.page.goto(`/panel/mensajes/${conversacionAna}`);
      await alm.page.waitForURL((u) => u.pathname === "/panel");
      const r = await alm.page.request.get(`/panel/mensajes/foto/${fotoPanel}`, { maxRedirects: 0 });
      expect(r.status()).toBe(403);
      expect(r.headers()["cache-control"]).toBe("no-store");
    } finally {
      await alm.contexto.close();
    }
  });

  test("5. La bandeja: filtros, orden, búsqueda por nombre, correo y número de pedido, y axe", async ({ page }) => {
    test.setTimeout(150_000);
    const bea = await crearUsuario();
    const cami = await crearUsuario();
    await consultaPg("update public.clientes set nombre = $2 where id = $1", [bea.clienteId, `Bea ${MARCA_BANDEJA}`]);
    await consultaPg("update public.clientes set nombre = $2 where id = $1", [cami.clienteId, `Cami ${MARCA_BANDEJA}`]);
    const pedidoCami = await pedidoConToken({ sb: cami.sb });
    conversacionCami = await sembrarConversacion({ clienteId: cami.clienteId! });
    conversacionBea = await sembrarConversacion({ clienteId: bea.clienteId! });
    conversaciones.push(conversacionCami, conversacionBea);
    // Cami escribe primero: es la que más espera.
    await escribeLaClienta({ conversacionId: conversacionCami, texto: "¿Ya salió mi paquete? (e2e P4)", pedidoId: pedidoCami.id });
    await escribeLaClienta({ conversacionId: conversacionBea, texto: "¿Les van a llegar más peluches? (e2e P4)" });

    await test.step("la búsqueda desde el formulario conserva el filtro; «Sin contestar», de la que más espera a la que menos", async () => {
      await ir(page, "/panel/mensajes?filtro=sin_contestar");
      await contenido(page).getByRole("searchbox", { name: "Buscar por nombre, correo o número de pedido" }).fill(MARCA_BANDEJA);
      await contenido(page).getByRole("button", { name: "Buscar", exact: true }).click();
      await page.waitForURL(
        (u) => u.searchParams.get("filtro") === "sin_contestar" && u.searchParams.get("q") === MARCA_BANDEJA,
      );
      expect(await filas(page)).toEqual([conversacionCami, conversacionBea]);
      await expect(contenido(page).getByRole("link", { name: "Sin contestar", exact: true })).toHaveAttribute("aria-current", "page");
      const deBea = filaBandeja(page, conversacionBea);
      await expect(deBea).toContainText(`Bea ${MARCA_BANDEJA}`);
      await expect(deBea).toContainText("¿Les van a llegar más peluches? (e2e P4)");
      await expect(deBea).toContainText(/espera hace \d+ min/);
      await expect(deBea).toContainText("sin leer");
      await expect(filaBandeja(page, conversacionCami)).toContainText(pedidoCami.numero);
      await sinViolaciones(page);
    });

    await test.step("«Todas» pone primero las que esperan; «Resueltas» no tiene ninguna de las dos", async () => {
      await ir(page, `/panel/mensajes?q=${MARCA_BANDEJA}`);
      expect(await filas(page)).toEqual([conversacionCami, conversacionBea]);
      await expect(contenido(page).getByRole("link", { name: "Todas", exact: true })).toHaveAttribute("aria-current", "page");
      await ir(page, `/panel/mensajes?filtro=resueltas&q=${MARCA_BANDEJA}`);
      expect(await filas(page)).toEqual([]);
      await expect(contenido(page).getByText(BUSQUEDA_VACIA)).toBeVisible();
    });

    await test.step("por correo, por número de pedido y sin resultados", async () => {
      await ir(page, `/panel/mensajes?q=${encodeURIComponent(bea.email)}`);
      expect(await filas(page)).toEqual([conversacionBea]);
      await ir(page, `/panel/mensajes?q=${encodeURIComponent(pedidoCami.numero)}`);
      expect(await filas(page)).toEqual([conversacionCami]);
      // El de Ana también se encuentra por su número: la conversación de la cuenta dueña del pedido.
      await ir(page, `/panel/mensajes?q=${encodeURIComponent(pedidoAna.numero)}`);
      expect(await filas(page)).toEqual([conversacionAna]);
      await ir(page, `/panel/mensajes?q=${MARCA_BANDEJA}nadie`);
      expect(await filas(page)).toEqual([]);
      await expect(contenido(page).getByText(BUSQUEDA_VACIA)).toBeVisible();
    });
  });

  test("6. Abrir la marca leída sin contestarla; «Marcar como resuelta»; la clienta escribe y se reabre", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await ir(page, `/panel/mensajes/${conversacionBea}`);
    await expect(mensajesPanel(page).getByText("¿Les van a llegar más peluches? (e2e P4)")).toBeVisible();
    // La marca la pone Conversacion cuando ya está a la vista (P4-4), no la lectura del servidor.
    await expect.poll(async () => (await marcas(conversacionBea)).sin_leer, { timeout: 15_000 }).toBe(false);
    expect((await marcas(conversacionBea)).esperando, "leer no es contestar").toBe(true);

    await esperarRecarga(page, () => contenido(page).getByRole("button", { name: "Marcar como resuelta" }).click());
    await expect(contenido(page).getByText(/^Resuelta el \d{2}\/\d{2} a las \d{2}:\d{2} por .+$/)).toBeVisible();
    await expect(contenido(page).getByRole("button", { name: "Marcar como resuelta" })).toHaveCount(0);
    expect((await marcas(conversacionBea)).estado).toBe("resuelta");
    await ir(page, `/panel/mensajes?filtro=resueltas&q=${MARCA_BANDEJA}`);
    expect(await filas(page)).toEqual([conversacionBea]);

    await escribeLaClienta({ conversacionId: conversacionBea, texto: "Otra pregunta: ¿envían a Mérida? (e2e P4)" });
    expect(await marcas(conversacionBea)).toMatchObject({ estado: "abierta", esperando: true, sin_leer: true });
    await ir(page, `/panel/mensajes/${conversacionBea}`);
    await expect(mensajesPanel(page).getByText("Otra pregunta: ¿envían a Mérida? (e2e P4)")).toBeVisible();
    await expect(contenido(page).getByRole("button", { name: "Marcar como resuelta" })).toBeVisible();
    await expect(contenido(page).getByText(/^Resuelta el /)).toHaveCount(0);
  });

  test("7. La auxiliar ve «Mensajes sin contestar» en «Hoy», con el caso más viejo y su botón", async ({ browser }) => {
    test.setTimeout(90_000);
    const aux = await entrar(browser, auxiliar);
    try {
      await expect(async () => {
        const [d] = await consultaPg<{ n: number; id: string }>(
          `select count(*)::int as n, (array_agg(id order by esperando_desde, id))[1]::text as id
             from public.conversaciones where esperando_desde is not null`,
        );
        expect(d.n, "Cami y Bea siguen sin contestar").toBeGreaterThanOrEqual(2);
        await ir(aux.page, "/panel");
        const tarjeta = aux.page
          .getByRole("list", { name: "Tareas de hoy" })
          .getByRole("listitem")
          .filter({ has: aux.page.getByRole("heading", { name: "Mensajes sin contestar" }) });
        await expect(tarjeta).toContainText(`${d.n} pendientes`, { timeout: 3_000 });
        await expect(tarjeta).toContainText(`${d.n} sin contestar`);
        await expect(tarjeta.getByRole("link", { name: /^el más viejo lleva / })).toHaveAttribute(
          "href",
          `/panel/mensajes/${d.id}`,
        );
        await expect(tarjeta.getByRole("link", { name: "Ver: Mensajes sin contestar" })).toHaveAttribute(
          "href",
          "/panel/mensajes?filtro=sin_contestar",
        );
      }).toPass({ timeout: 45_000 });
    } finally {
      await aux.contexto.close();
    }
  });

  test("8. El contador «Mensajes, N sin leer» es el de la base y baja al abrir una conversación y volver", async ({ page }) => {
    test.setTimeout(90_000);
    const sinLeer = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int as n from public.conversaciones where tienda_sin_leer_desde is not null",
        )
      )[0].n;
    const nombre = (n: number) => (n > 0 ? `Mensajes, ${n} sin leer` : "Mensajes");

    let antes = 0;
    await expect(async () => {
      antes = await sinLeer();
      expect(antes, "Cami sigue sin leer").toBeGreaterThan(0);
      await ir(page, "/panel");
      await expect(menu(page).getByRole("link", { name: nombre(antes), exact: true })).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 45_000 });

    await ir(page, `/panel/mensajes/${conversacionCami}`);
    await expect.poll(async () => (await marcas(conversacionCami)).sin_leer, { timeout: 15_000 }).toBe(false);
    // Revisión de la rama, A2 (D3-1): se vuelve con el enlace de la página, sin otra navegación; el menú ya
    // trae la N nueva (con un enlace suave el layout no se volvía a pintar y se quedaba en la de antes).
    await contenido(page).getByRole("link", { name: "← Volver a Mensajes" }).click();
    await page.waitForURL((u) => u.pathname === "/panel/mensajes");
    const ahora = await sinLeer();
    expect(ahora).toBeLessThan(antes);
    await expect(menu(page).getByRole("link", { name: nombre(ahora), exact: true })).toBeVisible({ timeout: 10_000 });
  });

  // P5·T7 · 15.2-3: si la tienda abre la conversación antes de 15 minutos, el aviso se descarta al tomarlo
  // (la premisa, diseño 9) y no sale el correo; el de la conversación que nadie abrió sí sale.
  test("9. Abrir antes de 15 minutos evita el correo a la tienda; el de la que nadie abrió sí sale", async ({
    page,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(150_000);
    const TIENDA = `${MARCA}-tienda-p5p@saskesita.test`;
    await consultaPg(
      `update public.configuracion
          set valor = valor || jsonb_build_object('correos_tienda', jsonb_build_array($1::text))
        where clave = 'avisos'`,
      [TIENDA],
    );
    await borrarCorreosPara(TIENDA);
    const abierta = await pedidoConToken();
    const cerrada = await pedidoConToken();
    const convAbierta = await sembrarConversacion({ pedidoId: abierta.id });
    const convCerrada = await sembrarConversacion({ pedidoId: cerrada.id });
    conversaciones.push(convAbierta, convCerrada);
    await escribeLaClienta({ conversacionId: convAbierta, texto: "¿Me cambian la dirección? (e2e P5)" });
    await escribeLaClienta({ conversacionId: convCerrada, texto: "¿Puedo pagar mañana? (e2e P5)" });

    await test.step("la dueña abre una antes de los 15 minutos: queda leída", async () => {
      await ir(page, `/panel/mensajes/${convAbierta}`);
      await expect(mensajesPanel(page).getByText("¿Me cambian la dirección? (e2e P5)")).toBeVisible();
      await expect.poll(async () => (await marcas(convAbierta)).sin_leer, { timeout: 15_000 }).toBe(false);
    });

    await test.step("al adelantar su aviso, el trabajador lo descarta con 'premisa' y no sale nada", async () => {
      await adelantarAvisosChat(request, convAbierta);
      const filasAviso = await consultaPg<{ enviado: boolean; descartado: boolean; ultimo_error: string | null }>(
        `select enviado_en is not null as enviado, descartado_en is not null as descartado, ultimo_error
           from public.avisos where tipo = 'tienda_mensaje_nuevo' and datos->>'conversacion_id' = $1`,
        [convAbierta],
      );
      expect(filasAviso).toEqual([{ enviado: false, descartado: true, ultimo_error: "premisa" }]);
      expect(await correosPara(TIENDA)).toEqual([]);
    });

    await test.step("la que nadie abrió sí manda «Tienes un mensaje nuevo…», sin el texto", async () => {
      await adelantarAvisosChat(request, convCerrada);
      await expect.poll(async () => (await correosPara(TIENDA)).length, { timeout: 15_000 }).toBe(1);
      const [correo] = await correosPara(TIENDA);
      expect(correo.Subject).toMatch(new RegExp(`^Tienes un mensaje nuevo de .+ \\(pedido ${cerrada.numero}\\)$`));
      const texto = await textoDe(correo.ID);
      expect(texto).toMatch(new RegExp(`Abrir en el panel: https?://[^/\\s]+/panel/mensajes/${convCerrada}`));
      expect(texto).not.toContain("¿Puedo pagar mañana? (e2e P5)");
      expect(texto).not.toContain(abierta.numero);
    });
  });

  // Revisión de la rama, A10 (hueco 3): al volver a la pestaña, RefrescarAlVolver hace router.refresh() y
  // Conversacion lee con una Server Action en el mismo evento. Es el terreno del bug de Next 16 #86055/#98303,
  // que ya dejó el panel en «Guardando…» cuando un refresh y una acción se cruzaron.
  test("10. Ocultar y volver a mostrar la conversación con un mensaje nuevo: aparece y la dueña contesta sin quedarse en «Enviando…»", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const PRIMERO = "Hola, ¿tienen envío a Puebla? (e2e A10)";
    const NUEVO = "Es para el sábado. (e2e A10)";
    const p = await pedidoConToken();
    const conv = await sembrarConversacion({ pedidoId: p.id });
    conversaciones.push(conv);
    await escribeLaClienta({ conversacionId: conv, texto: PRIMERO });
    /** Como si la dueña cambiara de pestaña: el estado que leen los componentes y su evento. */
    const pestana = (estado: "visible" | "hidden") =>
      page.evaluate((e) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => e });
        Object.defineProperty(document, "hidden", { configurable: true, get: () => e === "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      }, estado);
    /** Las dos peticiones que se cruzan al volver: el refresh del layout (RSC) y una Server Action. */
    const seCruzan = () =>
      Promise.all([
        page.waitForRequest((r) => r.headers()["rsc"] === "1" && !("next-action" in r.headers()), { timeout: 5_000 }),
        page.waitForRequest((r) => r.method() === "POST" && "next-action" in r.headers(), { timeout: 5_000 }),
      ]);
    const caja = contenido(page).getByRole("textbox", { name: "Tu mensaje" });
    const enviar = contenido(page).getByRole("button", { name: "Enviar", exact: true });
    const enviando = contenido(page).getByRole("button", { name: "Enviando…", exact: true });

    await ir(page, `/panel/mensajes/${conv}`);
    await expect(mensajesPanel(page).getByText(PRIMERO)).toBeVisible();
    await expect.poll(async () => (await marcas(conv)).sin_leer, { timeout: 15_000 }).toBe(false);

    await test.step("oculta, la clienta escribe y vuelve a mostrar: el mensaje nuevo aparece al volver", async () => {
      await pestana("hidden");
      await escribeLaClienta({ conversacionId: conv, texto: NUEVO });
      const cruce = seCruzan();
      await pestana("visible");
      await cruce;
      // Lo trae la lectura de «al volver» (la vuelta de cada 10 s tardaría más) y queda leído.
      await expect(mensajesPanel(page).getByText(NUEVO)).toBeVisible({ timeout: 5_000 });
      await expect.poll(async () => (await marcas(conv)).sin_leer, { timeout: 15_000 }).toBe(false);
    });

    await test.step("después, la dueña contesta: su respuesta aparece y nada se queda en «Enviando…»", async () => {
      await contestarEnPanel(page, "Sí, llega el viernes. (e2e A10)");
      await expect(enviando).toHaveCount(0);
      await expect(enviar).toBeVisible();
    });

    await test.step("si contesta en el mismo instante en que vuelve a la pestaña, el envío también termina", async () => {
      const RESPUESTA = "¿Te ayudo con algo más? (e2e A10)";
      await pestana("hidden");
      await caja.fill(RESPUESTA);
      // El refresh, la lectura y el envío salen en el mismo evento.
      const cruce = seCruzan();
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        document.dispatchEvent(new Event("visibilitychange"));
        const boton = [...document.querySelectorAll<HTMLButtonElement>("#contenido button")].find(
          (b) => b.textContent?.trim() === "Enviar",
        );
        if (!boton) throw new Error("No encontré «Enviar»");
        boton.click();
      });
      await cruce;
      await expect(caja).toHaveValue("", { timeout: 15_000 });
      await expect(mensajesPanel(page).getByText(RESPUESTA)).toBeVisible();
      await expect(enviando).toHaveCount(0);
      await expect(enviar).toBeVisible();
      const [n] = await consultaPg<{ n: number }>(
        "select count(*)::int as n from public.mensajes where conversacion_id = $1 and texto = $2",
        [conv, RESPUESTA],
      );
      expect(n.n, "se guardó una sola vez").toBe(1);
    });
  });
});

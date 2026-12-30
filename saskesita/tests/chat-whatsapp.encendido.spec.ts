/**
 * P7·T3 · Diseño 15.2-5: WhatsApp de punta a punta con la tienda encendida (decisión 15 y 2b).
 *  1. En «Mi pedido» (por el enlace y en la cuenta) y en las páginas de «Mi cuenta» no queda ningún wa.me
 *     dentro de main#contenido: el chat toma su lugar, también en «Cancelar», cuyo «escríbenos un mensaje»
 *     abre la caja con «Quiero cancelar mi pedido SK-…». El pie (fuera de main) y el ticket (hijo de <body>)
 *     conservan su WhatsApp.
 *  2. El tercer rechazo: el correo (Mailpit) dice «Escríbenos un mensaje» y su botón abre «Mi pedido» en
 *     #mensajes.
 *  3. Producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp.
 *  4. Con la tienda apagada, WhatsApp sigue como hoy.
 * El WhatsApp de Configuración → Contacto se fija en +52 744 000 1234 y vuelve al final. Corre con la
 * tienda encendida en la base LOCAL y los correos a Mailpit:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 tests/chat-whatsapp.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { seccionMensajes } from "./helpers/chat-e2e";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { borrarCorreosPara, correosPara, textoDe } from "./helpers/mailpit";
import { conComprobante, consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { cerrarBandeja } from "./helpers/simulacion";

test.describe.configure({ mode: "serial" });

const WHATSAPP = "+52 744 000 1234";
const WA = "https://wa.me/527440001234";
const WA_EN_MAIN = 'main#contenido a[href*="wa.me"]';
const PAGINAS_DE_LA_CUENTA = ["/cuenta", "/cuenta/pedidos", "/cuenta/datos", "/cuenta/puntos", "/cuenta/preventas", "/cuenta/mensajes"];

/** «por_validar» con lo de existencia ya enviado: «Cancelar» ya no deja cancelar y ofrece escribir (17.7). */
async function enRevisionConExistenciaEnviada(p: { id: string; pagoId: string }): Promise<void> {
  await conComprobante(p.pagoId);
  await consultaPg("update public.pedidos set existencia_enviada_en = now() where id = $1", [p.id]);
}

/** Dentro de main#contenido, ningún enlace a wa.me. */
async function sinWhatsAppEnMain(page: Page): Promise<void> {
  await expect(page.locator("main#contenido")).toBeVisible();
  await expect(page.locator(WA_EN_MAIN)).toHaveCount(0);
}

/** El pie conserva su WhatsApp, fuera de main#contenido. */
async function pieConWhatsApp(page: Page): Promise<void> {
  const pie = page.getByRole("link", { name: "WhatsApp de Saskesita" });
  await expect(pie).toHaveAttribute("href", WA);
  expect(await pie.evaluate((e) => e.closest("main#contenido") === null)).toBe(true);
}

/** El ticket imprimible (hijo directo de <body>, fuera de main) conserva « · WhatsApp <número>». */
async function ticketConWhatsApp(page: Page): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        (numero) =>
          [...document.body.children].some(
            (e) => !e.querySelector("main#contenido") && (e.textContent ?? "").includes(`WhatsApp ${numero}`),
          ),
        WHATSAPP,
      ),
    )
    .toBe(true);
}

const abrirBandeja = () =>
  consultaPg(`update public.configuracion set valor = valor || '{"pausado": false}'::jsonb where clave = 'avisos'`);

/**
 * Lo que hace pg_net cada 5 minutos: saca avisos de la bandeja hasta que llega a `para` un correo con
 * `asunto` cuyo texto trae `frase`. Los rechazos 1 y 2 llevan «Necesitamos otro comprobante»; el asunto
 * «Revisamos tu comprobante» y la frase confirman que es el tercero.
 */
async function correoCon(request: APIRequestContext, para: string, asunto: string, frase: string): Promise<string> {
  let texto = "";
  await expect
    .poll(
      async () => {
        const r = await request.post("/api/avisos/procesar", {
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        });
        expect(r.status()).toBe(200);
        for (const c of (await correosPara(para)).filter((m) => m.Subject === asunto)) {
          const t = await textoDe(c.ID);
          if (t.includes(frase)) {
            texto = t;
            return true;
          }
        }
        return false;
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe(true);
  return texto;
}

let contactoAntes: unknown = null;
let ana: UsuarioPrueba;
let pedidoDeAna = "";

test.describe("E2E · WhatsApp sale de «Mi pedido» y «Mi cuenta» con el chat (15.2-5)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    const [fila] = await consultaPg<{ valor: unknown }>("select valor from public.configuracion where clave = 'contacto'");
    contactoAntes = fila.valor;
    await consultaPg(
      `update public.configuracion set valor = valor || jsonb_build_object('whatsapp', $1::text) where clave = 'contacto'`,
      [WHATSAPP],
    );
    await encenderTienda(); // también revalida la configuración, con el contacto nuevo
  });
  test.afterAll(async () => {
    await cerrarBandeja();
    await consultaPg("update public.configuracion set valor = $1::jsonb where clave = 'contacto'", [
      JSON.stringify(contactoAntes),
    ]);
    await apagarTienda(); // revalida: el contacto de antes vuelve a las páginas
    await limpiarTodo();
  });

  test("«Mi pedido» y «Mi cuenta» sin wa.me dentro de main; el pie y el ticket conservan su WhatsApp; «escríbenos un mensaje» de Cancelar llena la caja", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    await test.step("1. «Mi pedido» por el enlace (invitada)", async () => {
      const p = await pedidoConToken();
      await enRevisionConExistenciaEnviada(p);
      const contexto = await nuevoContexto(browser);
      const page = await contexto.newPage();
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await sinWhatsAppEnMain(page);
      await pieConWhatsApp(page);
      await ticketConWhatsApp(page);
      const escribir = page.locator("main#contenido").getByRole("link", { name: "escríbenos un mensaje", exact: true });
      await expect(escribir).toHaveAttribute("href", `/pedido/${p.numero}?escribir=cancelar#mensajes`);
      await escribir.click();
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}\\?escribir=cancelar#mensajes$`));
      await expect(seccionMensajes(page).getByRole("textbox", { name: "Tu mensaje" })).toHaveValue(
        `Quiero cancelar mi pedido ${p.numero}.`,
      );
      await contexto.close();
    });

    await test.step("2. «Mi cuenta» y «Mi pedido» en la cuenta (Ana)", async () => {
      ana = await crearUsuario();
      const p = await pedidoConToken({ sb: ana.sb });
      pedidoDeAna = p.numero;
      await enRevisionConExistenciaEnviada(p);
      const contexto = await nuevoContexto(browser);
      const page = await contexto.newPage();
      await entrarPorPantalla(page, ana.email, ana.password);
      for (const ruta of PAGINAS_DE_LA_CUENTA) {
        await page.goto(ruta);
        await sinWhatsAppEnMain(page);
      }
      await page.goto(`/cuenta/pedidos/${encodeURIComponent(p.numero)}`);
      await sinWhatsAppEnMain(page);
      await pieConWhatsApp(page);
      await ticketConWhatsApp(page);
      await expect(page.getByRole("link", { name: "Escríbenos sobre este pedido" })).toHaveAttribute(
        "href",
        `/cuenta/mensajes?pedido=${p.numero}`,
      );
      const escribir = page.locator("main#contenido").getByRole("link", { name: "escríbenos un mensaje", exact: true });
      await expect(escribir).toHaveAttribute("href", `/cuenta/mensajes?pedido=${p.numero}&escribir=cancelar`);
      await escribir.click();
      await expect(page).toHaveURL(new RegExp(`/cuenta/mensajes\\?pedido=${p.numero}&escribir=cancelar$`));
      await expect(seccionMensajes(page).getByRole("textbox", { name: "Tu mensaje" })).toHaveValue(
        `Quiero cancelar mi pedido ${p.numero}.`,
      );
      await contexto.close();
    });
  });

  test("tercer rechazo: el correo dice «Escríbenos un mensaje» y su botón abre «Mi pedido» en #mensajes", async ({
    browser,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(180_000);
    const jefa = await crearAdmin();
    const p = await pedidoConToken();
    await borrarCorreosPara(p.email);
    for (let ronda = 1; ronda <= 3; ronda++) {
      const comprobante = await conComprobante(p.pagoId);
      const r = await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: [comprobante],
        p_motivo: "La imagen no se lee bien",
        p_tipo: "otro",
      });
      expect(r.error, `rechazo ${ronda}: ${r.error?.message}`).toBeNull();
    }

    await abrirBandeja();
    const texto = await correoCon(
      request,
      p.email,
      `Revisamos tu comprobante · ${p.numero}`,
      "Ya no puedes subir comprobantes desde el sitio. Escríbenos un mensaje antes del",
    );
    await cerrarBandeja();
    expect(texto).not.toContain("Escríbenos por WhatsApp antes del");
    const href = texto.match(/Escribir un mensaje: (\S+)/)?.[1] ?? "";
    expect(href).toMatch(/^https?:\/\/[^/\s]+\/p\/skp_[A-Za-z0-9_-]+#mensajes$/);

    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    const u = new URL(href);
    await page.goto(`${u.pathname}${u.hash}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}#mensajes$`));
    await expect(seccionMensajes(page)).toBeInViewport();
    await sinWhatsAppEnMain(page);
    await expect(
      page.locator("main#contenido").getByRole("link", { name: "Escribir un mensaje", exact: true }),
    ).toHaveAttribute("href", `/pedido/${p.numero}#mensajes`);
    await contexto.close();
  });

  test("producto, contacto, ayuda y recuperar el enlace siguen con WhatsApp", async ({ browser }) => {
    const v = await crearVariante({ precio: 350, stock: 3 });
    const [producto] = await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [v.productoId]);
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();

    await page.goto(`/producto/${producto.slug}`);
    await expect(page.getByRole("link", { name: /Preguntar por WhatsApp/ })).toHaveAttribute("href", WA);
    await pieConWhatsApp(page);

    await page.goto("/contacto");
    await expect(page.locator(WA_EN_MAIN)).not.toHaveCount(0);
    await expect(page.getByRole("link", { name: /Escríbenos por WhatsApp/ })).toHaveAttribute("href", WA);

    await page.goto("/ayuda");
    await expect(page.locator("main#contenido")).toContainText("¿Dudas? Escríbenos por WhatsApp");

    await page.goto("/pedido/recuperar");
    await expect(page.getByRole("link", { name: "Escríbenos por WhatsApp con tu número de pedido" })).toHaveAttribute(
      "href",
      new RegExp(`^${WA.replace(/[.]/g, "\\.")}(\\?text=.*)?$`),
    );
    await contexto.close();
  });

  test("con la tienda apagada, WhatsApp sigue como hoy", async ({ browser }) => {
    // Con la suite encendida (TIENDA_ENCENDIDA=1, B7 T2), apagarTienda regresa a la configuración del
    // globalSetup, que ya está encendida: este caso solo vale con la tienda apagada de verdad.
    test.skip(TIENDA_ENCENDIDA, "con la suite encendida no se puede apagar la tienda a media corrida");
    expect(pedidoDeAna, "el primer caso deja el pedido de Ana").not.toBe("");
    await apagarTienda();
    try {
      const contexto = await nuevoContexto(browser);
      const page = await contexto.newPage();
      await entrarPorPantalla(page, ana.email, ana.password);

      await page.goto("/cuenta");
      await expect(page.getByRole("link", { name: "Mensajes", exact: true })).toHaveCount(0);

      await page.goto("/cuenta/mensajes");
      const main = page.locator("main#contenido");
      await expect(main).toContainText("Muy pronto podrás escribirnos aquí. Mientras, escríbenos por WhatsApp.");
      await expect(main.locator(`a[href^="${WA}"]`).first()).toBeVisible();
      await expect(seccionMensajes(page).getByRole("textbox", { name: "Tu mensaje" })).toHaveCount(0);

      await page.goto(`/cuenta/pedidos/${encodeURIComponent(pedidoDeAna)}`);
      await expect(page.getByRole("link", { name: "Escríbenos sobre este pedido" })).toHaveCount(0);
      await expect(main.locator('a[href^="/cuenta/mensajes"]')).toHaveCount(0);
      await pieConWhatsApp(page);
      await contexto.close();
    } finally {
      await encenderTienda(); // el afterAll la vuelve a apagar con la configuración de antes
    }
  });
});

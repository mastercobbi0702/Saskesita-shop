/**
 * P3·T6 · Diseño 15.2-2: la invitada escribe en «Mensajes con la tienda» de «Mi pedido» y la tienda
 * contesta; su enlace vence, recibe uno nuevo y ve la misma conversación. Sin correo (P3-5): la respuesta
 * de la tienda sale de la base (contestarDesdeLaBase) y el enlace nuevo de tokenDe, que es lo que hace
 * «Envíame un enlace nuevo» sin el correo. Corre con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-invitada.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import {
  adelantarAvisosChat,
  contestarDesdeLaBase,
  conversacionDe,
  escribirYEnviar,
  seccionMensajes,
} from "./helpers/chat-e2e";
import { crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg, pedidoConToken, tokenDe } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { borrarCorreosPara, correosPara, esperarCorreo, textoDe } from "./helpers/mailpit";

test.describe.configure({ mode: "serial" });

test.describe("E2E · mensajes de la invitada en «Mi pedido» con la tienda encendida", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("escribe, la tienda contesta sin recargar y, con un enlace nuevo, ve la misma conversación (15.2-2)", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const p = await pedidoConToken();
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seccion = seccionMensajes(page);
    const registro = seccion.getByRole("log");

    await test.step("1. «Mensajes con la tienda», vacía, y pasa axe", async () => {
      await expect(seccion.getByText("Todavía no hay mensajes. ¿En qué te ayudamos?")).toBeVisible();
      const axe = await new AxeBuilder({ page }).include("#mensajes").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. Escribe y su mensaje sale firmado «Tú»", async () => {
      await escribirYEnviar(page, "Hola, ¿cuándo llega mi pedido?");
      await expect(registro.getByText("Hola, ¿cuándo llega mi pedido?")).toBeVisible();
      await expect(registro.getByText("Tú", { exact: true })).toBeVisible();
    });

    const conversacionId = await conversacionDe({ pedidoId: p.id });
    expect(conversacionId, "la conversación es del pedido").not.toBeNull();

    await test.step("3. La tienda contesta y sale en menos de 15 s, firmada «Saskesita», sin recargar", async () => {
      await page.evaluate(() => {
        (window as Window & { sinRecargar?: boolean }).sinRecargar = true;
      });
      await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: "Sale mañana por Estafeta." });
      await expect(registro.getByText("Sale mañana por Estafeta.")).toBeVisible({ timeout: 15_000 });
      await expect(registro.getByText("Saskesita", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => (window as Window & { sinRecargar?: boolean }).sinRecargar)).toBe(true);
    });

    await test.step("4. Con algo sin leer, arriba «Saskesita te contestó · Leer», que baja a #mensajes", async () => {
      await page.goto("about:blank");
      await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: "Te mandamos la guía al rato." });
      await page.goto(`/pedido/${p.numero}`);
      await expect(page.getByText("Saskesita te contestó")).toBeVisible();
      await page.getByRole("link", { name: "Leer", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}#mensajes$`));
    });

    await test.step("5. El enlace vence: /p/<token> manda a recuperarlo", async () => {
      await consultaPg(
        "update public.pedido_accesos set expira_en = now() - interval '1 minute' where token_hash = public._hash($1)",
        [p.token],
      );
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(/\/pedido\/recuperar\?motivo=vencido$/);
    });

    await test.step("6. Con un enlace nuevo, en otro navegador, la misma conversación y el borrador de ?escribir=", async () => {
      const nuevo = await tokenDe(p.id);
      const otro = await nuevoContexto(browser);
      const pagina = await otro.newPage();
      await pagina.goto(`/p/${nuevo}`);
      await expect(pagina).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const log = seccionMensajes(pagina).getByRole("log");
      for (const t of ["Hola, ¿cuándo llega mi pedido?", "Sale mañana por Estafeta.", "Te mandamos la guía al rato."]) {
        await expect(log.getByText(t)).toBeVisible();
      }
      expect(await conversacionDe({ pedidoId: p.id })).toBe(conversacionId);

      const caja = seccionMensajes(pagina).getByRole("textbox", { name: "Tu mensaje" });
      await pagina.goto(`/pedido/${p.numero}?escribir=cancelar`);
      await expect(caja).toHaveValue(`Quiero cancelar mi pedido ${p.numero}.`);
      await pagina.goto(`/pedido/${p.numero}?escribir=${encodeURIComponent("hola <b>")}`);
      await expect(caja).toHaveValue("");
      await otro.close();
    });
    await contexto.close();
  });

  test("un pedido de una cuenta abierto con su enlace manda a «Mi cuenta → Mensajes»", async ({ browser }) => {
    const ana = await crearUsuario();
    const p = await pedidoConToken({ sb: ana.sb });
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seccion = seccionMensajes(page);
    await expect(seccion.getByText("Este pedido es de una cuenta.")).toBeVisible();
    await expect(seccion.getByRole("link", { name: "Escríbenos desde Mi cuenta → Mensajes" })).toHaveAttribute(
      "href",
      `/cuenta/mensajes?pedido=${encodeURIComponent(p.numero)}`,
    );
    await expect(seccion.getByRole("textbox", { name: "Tu mensaje" })).toHaveCount(0);
    expect(await conversacionDe({ pedidoId: p.id })).toBeNull();
    await contexto.close();
  });

  // P5·T7 · 15.2-2, el correo: con «Saskesita te contestó», el botón la lleva por su enlace propio a «Mi pedido»,
  // en #mensajes (el navegador conserva el ancla al seguir el 303 de /p/<token>, diseño 9).
  test("con el correo «Saskesita te contestó», el botón la lleva a #mensajes de su pedido (15.2-2)", async ({
    browser,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(150_000);
    const TIENDA = `${MARCA}-tienda-p5i@saskesita.test`;
    const PREGUNTA = "¿Ya salió mi pedido? (e2e P5)";
    const RESPUESTA = "Sale hoy por Estafeta. (e2e P5)";
    await consultaPg(
      `update public.configuracion
          set valor = valor || jsonb_build_object('correos_tienda', jsonb_build_array($1::text))
        where clave = 'avisos'`,
      [TIENDA],
    );
    const p = await pedidoConToken();
    await borrarCorreosPara(p.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    const otro = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await page.goto(`/p/${p.token}`);
      await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await escribirYEnviar(page, PREGUNTA);
      const conversacionId = await conversacionDe({ pedidoId: p.id });
      expect(conversacionId, "la conversación es del pedido").not.toBeNull();
      await page.goto("about:blank");
      await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: RESPUESTA });

      await adelantarAvisosChat(request, conversacionId!);
      const texto = await esperarCorreo(p.email, "Saskesita te contestó");
      expect(texto).toContain(
        `Tienes una respuesta de Saskesita sobre tu pedido ${p.numero}. Por seguridad, el mensaje no viene en este correo: léelo en «Mi pedido».`,
      );
      expect(texto).not.toContain(RESPUESTA);
      expect(texto).not.toContain(PREGUNTA);
      expect(texto).not.toMatch(/whatsapp|Ver mi pedido/i);
      expect((await correosPara(p.email)).filter((m) => m.Subject === "Saskesita te contestó")).toHaveLength(1);
      const href = texto.match(/Leer la respuesta: (\S+)/)?.[1] ?? "";
      expect(href).toMatch(/^https?:\/\/[^/\s]+\/p\/skp_[A-Za-z0-9_-]+#mensajes$/);

      // A la tienda, su aviso con el número del pedido y el botón al panel, sin el texto.
      const tienda = (await correosPara(TIENDA)).filter((m) => m.Subject.endsWith(`(pedido ${p.numero})`));
      expect(tienda).toHaveLength(1);
      const textoTienda = await textoDe(tienda[0].ID);
      expect(textoTienda).toContain(`/panel/mensajes/${conversacionId}`);
      expect(textoTienda).not.toContain(PREGUNTA);

      // El botón, en otro navegador (como al abrir el correo en el celular).
      const u = new URL(href);
      const pagina = await otro.newPage();
      await pagina.goto(`${u.pathname}${u.hash}`);
      await expect(pagina).toHaveURL(new RegExp(`/pedido/${p.numero}#mensajes$`));
      const seccion = seccionMensajes(pagina);
      await expect(seccion).toBeInViewport();
      await expect(seccion.getByRole("log").getByText(RESPUESTA)).toBeVisible();
    } finally {
      await otro.close();
      await contexto.close();
    }
  });
});

/**
 * P3·T7 · Diseño 15.2-1 (lo de la clienta): Ana abre su pedido, pulsa «Escríbenos sobre este pedido»,
 * escribe con una foto, luego manda solo una foto, y ve la respuesta firmada «Saskesita» en menos de
 * 15 s sin recargar. La respuesta sale de la base (contestarDesdeLaBase); lo de la dueña en el panel es de
 * P4·T10 y los correos de P5·T7, que agregan sus pruebas al final de este describe. Corre con la tienda
 * encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido --workers 1 tests/chat-clienta.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { borrarFotosChatDePrueba } from "./helpers/chat";
import {
  adelantarAvisosChat,
  adjuntar,
  contestarDesdeLaBase,
  contestarEnPanel,
  conversacionDe,
  escribirYEnviar,
  filaBandeja,
  mensajesPanel,
  seccionMensajes,
} from "./helpers/chat-e2e";
import { crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { abrirDuena, ir } from "./helpers/simulacion";
import { borrarCorreosPara, correosPara, esperarCorreo } from "./helpers/mailpit";

test.describe.configure({ mode: "serial" });

/** Un PNG de 1×1 de verdad: `reducir` lo puede dibujar (los bytes de `bytesFoto` no son una imagen). */
const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==",
  "base64",
);
const foto = (name: string) => ({ name, mimeType: "image/png", buffer: PNG_1X1 });

const conversaciones: string[] = [];

test.describe("E2E · «Mi cuenta → Mensajes» con la tienda encendida", () => {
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
    // Lo que subió el navegador no lo anotó `subirFotoClienta`: se borra aquí por su ruta, antes de que
    // `limpiarTodo` (→ `limpiarPorMarca`, que también limpia el depósito `mensajes`; 5.12) borre las filas.
    const subidas = await consultaPg<{ ruta: string }>(
      "select ruta from public.mensajes_fotos where conversacion_id = any($1::uuid[])",
      [conversaciones],
    );
    await borrarFotosChatDePrueba(subidas.map((f) => f.ruta));
    await limpiarTodo();
  });

  test("Ana escribe sobre su pedido con una foto, manda solo una foto y ve la respuesta sin recargar (15.2-1)", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const ana = await crearUsuario();
    const p = await pedidoConToken({ sb: ana.sb });
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await entrarPorPantalla(page, ana.email, ana.password);
    const seccion = seccionMensajes(page);
    const registro = seccion.getByRole("log");

    await test.step("1. «Mensajes» en el menú; la página vacía pasa axe", async () => {
      await page.goto("/cuenta");
      await page.getByRole("link", { name: "Mensajes", exact: true }).click();
      await expect(page).toHaveURL(/\/cuenta\/mensajes$/);
      await expect(page.getByRole("heading", { name: "Mensajes con Saskesita" })).toBeVisible();
      await expect(seccion.getByText("Todavía no hay mensajes. ¿En qué te ayudamos?")).toBeVisible();
      const axe = await new AxeBuilder({ page })
        .include('[aria-labelledby="mensajes-titulo"]')
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. Desde su pedido, «Escríbenos sobre este pedido» marca el pedido", async () => {
      await page.goto(`/cuenta/pedidos/${encodeURIComponent(p.numero)}`);
      await page.getByRole("link", { name: "Escríbenos sobre este pedido" }).click();
      await expect(page).toHaveURL(new RegExp(`/cuenta/mensajes\\?pedido=${p.numero}$`));
      await expect(seccion.getByText(`Sobre el pedido ${p.numero}`)).toBeVisible();
      await expect(seccion.getByRole("button", { name: "Quitar" })).toBeVisible();
    });

    await test.step("3. Escribe con una foto: sale con su etiqueta y su miniatura", async () => {
      await adjuntar(page, [foto("empaque.png")]);
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible();
      await escribirYEnviar(page, "¿Me pueden mandar otra foto del empaque?");
      await expect(registro.getByText("¿Me pueden mandar otra foto del empaque?")).toBeVisible();
      await expect(registro.getByRole("link", { name: `Sobre el pedido ${p.numero}` })).toHaveAttribute(
        "href",
        `/cuenta/pedidos/${encodeURIComponent(p.numero)}`,
      );
      await expect(registro.getByRole("button", { name: "Foto 1 de 1" })).toBeVisible();
    });

    const conversacionId = await conversacionDe({ clienteId: ana.clienteId! });
    expect(conversacionId, "la conversación es de la cuenta").not.toBeNull();
    conversaciones.push(conversacionId!);

    await test.step("4. La foto llegó en JPEG y quedó pegada al mensaje marcado con el pedido", async () => {
      const filas = await consultaPg<{ pedido_id: string | null; texto: string; mime: string; ruta: string }>(
        `select m.pedido_id, m.texto, f.mime, f.ruta
           from public.mensajes m join public.mensajes_fotos f on f.mensaje_id = m.id
          where m.conversacion_id = $1`,
        [conversacionId],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ pedido_id: p.id, texto: "¿Me pueden mandar otra foto del empaque?", mime: "image/jpeg" });
      expect(filas[0].ruta).toMatch(/\.jpg$/);
    });

    await test.step("5. Un mensaje con solo una foto", async () => {
      await adjuntar(page, [foto("otra.png")]);
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible();
      await seccion.getByRole("button", { name: "Enviar" }).click();
      await expect(seccion.getByText("Lista", { exact: true })).toHaveCount(0, { timeout: 15_000 });
      await expect(registro.getByText("1 foto", { exact: true })).toHaveCount(1);
      const [solo] = await consultaPg<{ texto: string; fotos: number }>(
        `select m.texto, (select count(*)::int from public.mensajes_fotos f where f.mensaje_id = m.id) as fotos
           from public.mensajes m where m.conversacion_id = $1 order by m.id desc limit 1`,
        [conversacionId],
      );
      expect(solo).toEqual({ texto: "", fotos: 1 });
    });

    await test.step("6. La respuesta sale en menos de 15 s, firmada «Saskesita», sin recargar, y queda leída", async () => {
      await page.evaluate(() => {
        (window as Window & { sinRecargar?: boolean }).sinRecargar = true;
      });
      const id = await contestarDesdeLaBase({ conversacionId: conversacionId!, texto: "¡Claro! Te la mandamos hoy." });
      await expect(registro.getByText("¡Claro! Te la mandamos hoy.")).toBeVisible({ timeout: 15_000 });
      await expect(registro.getByText("Saskesita", { exact: true })).toBeVisible();
      expect(await page.evaluate(() => (window as Window & { sinRecargar?: boolean }).sinRecargar)).toBe(true);
      await expect
        .poll(async () => {
          const [c] = await consultaPg<{ hasta: string }>(
            "select clienta_leyo_hasta::text as hasta from public.conversaciones where id = $1",
            [conversacionId],
          );
          return Number(c.hasta);
        })
        .toBe(id);
    });

    await test.step("7. El visor abre la foto en grande y se cierra con Esc", async () => {
      await registro.getByRole("button", { name: "Foto 1 de 1" }).first().click();
      const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
      await expect(visor).toBeVisible();
      await expect
        .poll(() => visor.getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
        .toBeGreaterThan(0);
      await page.keyboard.press("Escape");
      await expect(visor).toBeHidden();
    });
    await contexto.close();
  });

  // P4·T10 · 15.2-1, la parte de la dueña: ve el contador y «Sobre el pedido», contesta desde el panel y Ana lo
  // lee en menos de 15 s sin recargar, firmado «Saskesita» (nunca el nombre de quien contestó).
  test("la dueña ve el mensaje de Ana en el panel, con su pedido y su foto, contesta, y Ana lo lee sin recargar (15.2-1)", async ({
    browser,
  }) => {
    test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
    test.setTimeout(180_000);
    const ana = await crearUsuario();
    const p = await pedidoConToken({ sb: ana.sb });
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    const duena = await abrirDuena(browser);
    try {
      await entrarPorPantalla(page, ana.email, ana.password);
      const seccion = seccionMensajes(page);
      const registro = seccion.getByRole("log");

      await page.goto(`/cuenta/mensajes?pedido=${encodeURIComponent(p.numero)}`);
      await adjuntar(page, [foto("caja.png")]);
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible();
      await escribirYEnviar(page, "La caja llegó golpeada, ¿qué hago? (e2e P4)");
      const conversacionId = await conversacionDe({ clienteId: ana.clienteId! });
      expect(conversacionId, "la conversación es de la cuenta").not.toBeNull();
      conversaciones.push(conversacionId!);

      await test.step("el menú del panel cuenta las conversaciones sin leer", async () => {
        await expect(async () => {
          const [{ n }] = await consultaPg<{ n: number }>(
            "select count(*)::int as n from public.conversaciones where tienda_sin_leer_desde is not null",
          );
          expect(n).toBeGreaterThan(0);
          await ir(duena.page, "/panel");
          await expect(
            duena.page
              .getByRole("navigation", { name: "Secciones del panel" })
              .getByRole("link", { name: `Mensajes, ${n} sin leer`, exact: true }),
          ).toBeVisible({ timeout: 3_000 });
        }).toPass({ timeout: 45_000 });
      });

      await test.step("en la bandeja y en la conversación: el texto, «Sobre el pedido» y la foto", async () => {
        // Por su correo: la base compartida puede tener más de 25 esperando antes que ella.
        await ir(duena.page, `/panel/mensajes?q=${encodeURIComponent(ana.email)}`);
        await filaBandeja(duena.page, conversacionId!).click();
        await duena.page.waitForURL((u) => u.pathname === `/panel/mensajes/${conversacionId}`);
        const lista = mensajesPanel(duena.page);
        await expect(lista.getByText("La caja llegó golpeada, ¿qué hago? (e2e P4)")).toBeVisible();
        await expect(lista.getByRole("link", { name: `Sobre el pedido ${p.numero}` })).toHaveAttribute(
          "href",
          `/panel/pedidos/${p.id}`,
        );
        const miniatura = lista.getByRole("img", { name: "Foto 1 de 1" });
        await expect(miniatura).toHaveAttribute("src", /^\/panel\/mensajes\/foto\/[0-9a-f-]{36}$/);
        await expect
          .poll(() => miniatura.evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
          .toBeGreaterThan(0);
      });

      await test.step("la dueña contesta y Ana lo lee en menos de 15 s, sin recargar, firmado «Saskesita»", async () => {
        await page.evaluate(() => {
          (window as Window & { sinRecargar?: boolean }).sinRecargar = true;
        });
        await contestarEnPanel(duena.page, "Lo sentimos mucho. Mándanos una foto de la caja por fuera. (e2e P4)");
        await expect(registro.getByText("Lo sentimos mucho. Mándanos una foto de la caja por fuera. (e2e P4)")).toBeVisible({
          timeout: 15_000,
        });
        await expect(registro.getByText("Saskesita", { exact: true }).last()).toBeVisible();
        expect(await page.evaluate(() => (window as Window & { sinRecargar?: boolean }).sinRecargar)).toBe(true);
        // Lo del panel no llega a la tienda web (P4-3): ni «contestó» ni el nombre de quien contestó.
        const [{ nombre }] = await consultaPg<{ nombre: string }>(
          `select ua.nombre from public.mensajes m join public.usuarios_admin ua on ua.id = m.personal_id
            where m.conversacion_id = $1 and m.autor = 'tienda' order by m.id desc limit 1`,
          [conversacionId],
        );
        await expect(seccion.getByText(/contestó/)).toHaveCount(0);
        expect(await page.content()).not.toContain(nombre);
      });
    } finally {
      await duena.contexto.close();
      await contexto.close();
    }
  });

  // P5·T7 · 15.2-1, el correo: Ana no lee la respuesta; la prueba adelanta el aviso y le llega a Mailpit un solo
  // «Saskesita te contestó», sin el texto, aunque la tienda mande tres. Su botón abre «Mi cuenta → Mensajes».
  test("Ana no lee: le llega un solo «Saskesita te contestó», sin el texto, aunque la tienda mande tres (15.2-1)", async ({
    browser,
    request,
  }) => {
    test.skip(process.env.RESEND_API_KEY !== "", "Solo con RESEND_API_KEY= vacía en la orden: nunca sale un correo real.");
    test.setTimeout(150_000);
    const TIENDA = `${MARCA}-tienda-p5c@saskesita.test`;
    const PREGUNTA = "¿Tienen la figura en rosa? (e2e P5)";
    const RESPUESTAS = ["Sí la tenemos. (e2e P5)", "Te apartamos una. (e2e P5)", "Llega el lunes. (e2e P5)"];
    await consultaPg(
      `update public.configuracion
          set valor = valor || jsonb_build_object('correos_tienda', jsonb_build_array($1::text))
        where clave = 'avisos'`,
      [TIENDA],
    );
    const ana = await crearUsuario();
    await borrarCorreosPara(ana.email);
    await borrarCorreosPara(TIENDA);
    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await entrarPorPantalla(page, ana.email, ana.password);
      await page.goto("/cuenta/mensajes");
      await escribirYEnviar(page, PREGUNTA);
      const conversacionId = await conversacionDe({ clienteId: ana.clienteId! });
      expect(conversacionId, "la conversación es de la cuenta").not.toBeNull();
      conversaciones.push(conversacionId!);
      // Ana deja la página: nadie lee lo que conteste la tienda.
      await page.goto("about:blank");

      await test.step("la tienda manda tres mensajes: un solo aviso a Ana, con sus 15 minutos", async () => {
        for (const texto of RESPUESTAS) await contestarDesdeLaBase({ conversacionId: conversacionId!, texto });
        const avisos = await consultaPg<{ espera: number }>(
          `select extract(epoch from enviar_desde - now())::int as espera from public.avisos
            where tipo = 'te_contestamos' and datos->>'conversacion_id' = $1`,
          [conversacionId],
        );
        expect(avisos).toHaveLength(1);
        expect(avisos[0].espera).toBeGreaterThan(800);
      });

      let href = "";
      await test.step("al adelantarlo, a Mailpit le llega uno solo, sin el texto; y uno a la tienda, también sin él", async () => {
        await adelantarAvisosChat(request, conversacionId!);
        const texto = await esperarCorreo(ana.email, "Saskesita te contestó");
        expect(texto).toContain(
          "Tienes una respuesta de Saskesita. Por seguridad, el mensaje no viene en este correo: léelo en Mi cuenta → Mensajes.",
        );
        href = texto.match(/Leer la respuesta: (\S+)/)?.[1] ?? "";
        expect(href).toMatch(/^https?:\/\/[^/\s]+\/cuenta\/mensajes$/);
        for (const t of [PREGUNTA, ...RESPUESTAS]) expect(texto).not.toContain(t);
        expect(texto).not.toMatch(/whatsapp|\/p\/skp_/i);
        expect((await correosPara(ana.email)).filter((m) => m.Subject === "Saskesita te contestó")).toHaveLength(1);

        const tienda = (await correosPara(TIENDA)).filter((m) => m.Subject.startsWith("Tienes un mensaje nuevo de "));
        expect(tienda).toHaveLength(1);
        const textoTienda = await esperarCorreo(TIENDA, tienda[0].Subject);
        expect(textoTienda).toMatch(new RegExp(`Abrir en el panel: https?://[^/\\s]+/panel/mensajes/${conversacionId}`));
        expect(textoTienda).not.toContain(PREGUNTA);
      });

      await test.step("el botón del correo abre «Mi cuenta → Mensajes» con las tres respuestas", async () => {
        await page.goto(new URL(href).pathname);
        const registro = seccionMensajes(page).getByRole("log");
        for (const t of RESPUESTAS) await expect(registro.getByText(t)).toBeVisible();
      });
    } finally {
      await contexto.close();
    }
  });
});

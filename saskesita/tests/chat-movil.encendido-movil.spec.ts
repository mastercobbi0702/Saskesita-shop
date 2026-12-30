/**
 * P3·T9 · Diseño 15.2-4: el chat desde Safari de iPhone (WebKit, iPhone 13) con la tienda encendida, en
 * «Mi pedido» por enlace, como tests/subida-celular.encendido-movil.spec.ts:1-11:
 *  - un archivo HEIC que el navegador no abre da CHAT_FOTO_INVALIDA, sin tocar la base;
 *  - una foto de 4032×3024 de más de 5 MB, con GPS, se manda sola (sin texto), reducida a 2000 px y sin GPS (Safari le pone su propio Exif, sin GPS);
 *  - la caja y el visor se usan con el dedo, sin scroll horizontal, y la sección pasa axe.
 *  - al recargar con mensajes ya pintados, la página hidrata sin errores (Safari formatea la hora del `<time>`
 *    distinto que el servidor; Burbuja lleva `suppressHydrationWarning`).
 * Corre solo, con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project encendido-movil --workers 1 tests/chat-movil.encendido-movil.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { borrarFotosChatDePrueba } from "./helpers/chat";
import { conversacionDe, seccionMensajes } from "./helpers/chat-e2e";
import { admin } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { conExifGps, dimensionesJpeg, imagenDeRuido, tieneGps } from "./helpers/imagenes";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

const MB = 1024 * 1024;
const FOTO_INVALIDA = "Esa foto no se pudo leer. Prueba con otra o con una captura de pantalla.";

/** «Agregar fotos» con el dedo: el selector del sistema se abre y se le dan los archivos (sin `capture`, P3-7). */
async function elegirConElDedo(page: Page, seccion: Locator, archivo: { name: string; mimeType: string; buffer: Buffer }) {
  const [selector] = await Promise.all([
    page.waitForEvent("filechooser"),
    seccion.getByRole("button", { name: "Agregar fotos" }).tap(),
  ]);
  expect(selector.isMultiple()).toBe(true);
  await selector.setFiles(archivo);
}

/** Sin scroll horizontal: la página cabe en la pantalla del iPhone. */
async function sinScrollHorizontal(page: Page) {
  const { ancho, vista } = await page.evaluate(() => ({
    ancho: document.documentElement.scrollWidth,
    vista: window.innerWidth,
  }));
  expect(ancho).toBeLessThanOrEqual(vista);
}

const conversaciones: string[] = [];

test.describe("E2E · el chat desde un iPhone con la tienda encendida (15.2-4)", () => {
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

  test("HEIC no entra; la foto grande con GPS sale sola, a 2000 px y sin GPS; caja y visor con el dedo", async ({
    page,
    browserName,
  }) => {
    test.setTimeout(150_000);
    expect(browserName).toBe("webkit");
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });

    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const seccion = seccionMensajes(page);
    const registro = seccion.getByRole("log");
    const fotosDelPedido = async () => {
      const [f] = await consultaPg<{ n: number }>(
        `select count(*)::int as n from public.mensajes_fotos f
           join public.conversaciones c on c.id = f.conversacion_id
          where c.pedido_id = $1`,
        [p.id],
      );
      return f.n;
    };

    await test.step("1. «Mensajes con la tienda» cabe en la pantalla y pasa axe", async () => {
      await expect(seccion.getByText("Todavía no hay mensajes. ¿En qué te ayudamos?")).toBeVisible();
      await sinScrollHorizontal(page);
      const axe = await new AxeBuilder({ page }).include("#mensajes").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. Un HEIC que el navegador no abre da CHAT_FOTO_INVALIDA, sin tocar la base", async () => {
      await elegirConElDedo(page, seccion, {
        name: "IMG_0001.HEIC",
        mimeType: "image/heic",
        buffer: Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(1024)]),
      });
      await expect(seccion.getByText(FOTO_INVALIDA)).toBeVisible({ timeout: 15_000 });
      await expect(seccion.getByRole("button", { name: "Enviar" })).toBeDisabled();
      expect(await fotosDelPedido()).toBe(0);
      await seccion.getByRole("button", { name: "Quitar la foto 1" }).tap();
      await expect(seccion.getByText(FOTO_INVALIDA)).toHaveCount(0);
    });

    await test.step("3. Una foto de 4032×3024 de más de 5 MB, con GPS, se manda sola, sin texto", async () => {
      const foto = conExifGps(await imagenDeRuido(page, 4032, 3024, "image/jpeg", 0.6));
      expect(foto.length, "la foto de prueba debe pesar más de 5 MB").toBeGreaterThan(5 * MB);
      expect(dimensionesJpeg(foto)).toEqual({ ancho: 4032, alto: 3024 });
      expect(tieneGps(foto), "la foto de prueba lleva GPS").toBe(true);

      await elegirConElDedo(page, seccion, { name: "IMG_0002.JPG", mimeType: "image/jpeg", buffer: foto });
      await expect(seccion.getByText("Lista", { exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(seccion.getByRole("textbox", { name: "Tu mensaje" })).toHaveValue("");
      const enviar = seccion.getByRole("button", { name: "Enviar" });
      await expect(enviar).toBeEnabled();
      await enviar.tap();
      await expect(seccion.getByText("Lista", { exact: true })).toHaveCount(0, { timeout: 15_000 });
      await expect(registro.getByText("1 foto", { exact: true })).toHaveCount(1);
    });

    const conversacionId = await conversacionDe({ pedidoId: p.id });
    expect(conversacionId, "la conversación es del pedido").not.toBeNull();
    conversaciones.push(conversacionId!);

    await test.step("4. En el depósito: JPEG de 2000×1500, sin GPS, del tamaño que dice la base", async () => {
      const filas = await consultaPg<{ texto: string; mime: string; ruta: string; tamano_bytes: number }>(
        `select m.texto, f.mime, f.ruta, f.tamano_bytes
           from public.mensajes m join public.mensajes_fotos f on f.mensaje_id = m.id
          where m.conversacion_id = $1`,
        [conversacionId],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ texto: "", mime: "image/jpeg" });
      expect(filas[0].tamano_bytes).toBeLessThanOrEqual(5 * MB);

      const { data, error } = await admin().storage.from("mensajes").download(filas[0].ruta);
      expect(error).toBeNull();
      const guardado = new Uint8Array(await data!.arrayBuffer());
      expect(guardado.length).toBe(filas[0].tamano_bytes);
      expect(dimensionesJpeg(guardado)).toEqual({ ancho: 2000, alto: 1500 });
      expect(tieneGps(guardado), "la foto guardada no lleva GPS (Safari sí le pone su propio Exif)").toBe(false);
    });

    await test.step("5. El visor abre la foto con el dedo y «Cerrar» lo cierra", async () => {
      await registro.getByRole("button", { name: "Foto 1 de 1" }).tap();
      const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
      await expect(visor).toBeVisible();
      await expect
        .poll(() => visor.getByRole("img").evaluate((i: HTMLImageElement) => i.naturalWidth), { timeout: 15_000 })
        .toBeGreaterThan(0);
      await sinScrollHorizontal(page);
      await visor.getByRole("button", { name: "Cerrar" }).tap();
      await expect(visor).toBeHidden();
    });

    await test.step("6. La caja con el dedo: escribe y manda un texto", async () => {
      const caja = seccion.getByRole("textbox", { name: "Tu mensaje" });
      await caja.tap();
      await page.keyboard.type("¿Ya la vieron?");
      await seccion.getByRole("button", { name: "Enviar" }).tap();
      await expect(caja).toHaveValue("", { timeout: 15_000 });
      await expect(registro.getByText("¿Ya la vieron?")).toBeVisible();
      await sinScrollHorizontal(page);
    });

    await test.step("7. Al recargar con mensajes ya pintados, la página hidrata sin errores en la consola", async () => {
      const errores: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") errores.push(m.text());
      });
      page.on("pageerror", (e) => errores.push(`${e.name}: ${e.message}`));
      await page.reload();
      await expect(registro.getByText("¿Ya la vieron?")).toBeVisible();
      await expect(registro.getByText("1 foto", { exact: true })).toHaveCount(1);
      await expect(registro.locator("time")).toHaveCount(2);
      // El visor solo abre con la página ya hidratada: para entonces React ya reportó cualquier desajuste.
      await registro.getByRole("button", { name: "Foto 1 de 1" }).tap();
      const visor = page.getByRole("dialog", { name: "Foto del mensaje" });
      await expect(visor).toBeVisible();
      await visor.getByRole("button", { name: "Cerrar" }).tap();
      await expect(visor).toBeHidden();
      expect(errores.filter((e) => /hydrat|#418|#425/i.test(e))).toEqual([]);
    });
  });
});

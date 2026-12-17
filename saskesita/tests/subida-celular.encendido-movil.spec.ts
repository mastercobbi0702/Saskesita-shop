/**
 * B3 T14 (inv:compra-pago/F8/4 y F8/6) · Subir el comprobante desde Safari de
 * iPhone (WebKit, iPhone 13) con la tienda encendida:
 *  - «Mi pedido» por enlace cabe en la pantalla, sin scroll horizontal;
 *  - una foto HEIC y un PDF de 6 MB se rechazan en el navegador, sin tocar la base;
 *  - una foto de 4032×3024 de más de 5 MB se reduce a 2000 px y entra en revisión;
 *  - «Reemplazar el que subí» sustituye el comprobante en la misma ronda.
 * Corre solo, con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test --project=encendido-movil --workers 1
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { admin, anonimo } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { dimensionesJpeg } from "./helpers/imagenes";
import { borrarSubidasDePrueba, consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });

const MB = 1024 * 1024;

/**
 * Una imagen de ruido gris hecha con canvas en la página: el ruido no se
 * comprime, así que pesa como una foto real del carrete. Los bytes pasan a
 * Node en base64.
 */
async function imagenDeRuido(page: Page, ancho: number, alto: number, mime: string, calidad: number) {
  const base64 = await page.evaluate(
    async ([w, h, tipo, q]) => {
      const lienzo = document.createElement("canvas");
      lienzo.width = w;
      lienzo.height = h;
      const ctx = lienzo.getContext("2d")!;
      const img = ctx.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = Math.random() * 255;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const blob = await new Promise<Blob | null>((r) => lienzo.toBlob(r, tipo, q));
      const bytes = new Uint8Array(await blob!.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(bin);
    },
    [ancho, alto, mime, calidad] as const,
  );
  return Buffer.from(base64, "base64");
}

type Comprobante = { id: string; archivo_url: string; estado_revision: string; ronda: number; mime: string; tamano_bytes: number };

const comprobantesDe = (pagoId: string) =>
  consultaPg<Comprobante>(
    `select id, archivo_url, estado_revision, ronda, mime, tamano_bytes
       from public.comprobantes where pago_id = $1 order by subido_en`,
    [pagoId],
  );

test.describe("E2E · subir el comprobante desde un iPhone con la tienda encendida (B3 T14)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );

  const pagos: string[] = [];
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidos = await consultaPg<{ archivo_url: string }>(
      "select archivo_url from public.comprobantes where pago_id = any($1::uuid[]) and archivo_url is not null",
      [pagos],
    );
    await borrarSubidasDePrueba(subidos.map((c) => c.archivo_url));
    await limpiarTodo();
  });

  test("HEIC y PDF de 6 MB se rechazan; la foto grande se reduce a 2000 px y se puede reemplazar", async ({
    page,
    browserName,
  }) => {
    test.setTimeout(150_000);
    expect(browserName).toBe("webkit");
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });

    // 1. El pedido, con la tienda encendida, y «Mi pedido» por su enlace.
    const v = await crearVariante({ precio: 480, stock: 5 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: { ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]), acepta_terminos: true },
    });
    expect(r.error).toBeNull();
    const { numero, token } = r.data as { numero: string; token: string };
    const [p] = await consultaPg<{ id: string; pago_id: string }>(
      `select p.id, g.id as pago_id from public.pedidos p join public.pagos g on g.pedido_id = p.id
        where p.numero = $1`,
      [numero],
    );
    pagos.push(p.pago_id);
    await page.goto(`/p/${token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${numero}$`));
    const principal = page.getByRole("main");
    const entrada = page.locator('input[type="file"][aria-label="Subir comprobante"]');

    await test.step("2. «Completa tu transferencia» y «Subir comprobante», sin scroll horizontal", async () => {
      await expect(principal.getByRole("heading", { name: "Completa tu transferencia" })).toBeVisible();
      await expect(principal.getByRole("button", { name: "Subir comprobante" })).toBeVisible();
      const { ancho, vista } = await page.evaluate(() => ({
        ancho: document.documentElement.scrollWidth,
        vista: window.innerWidth,
      }));
      expect(ancho).toBeLessThanOrEqual(vista);
    });

    await test.step("3. Una foto HEIC se rechaza en el navegador", async () => {
      await entrada.setInputFiles({
        name: "IMG_0001.HEIC",
        mimeType: "image/heic",
        buffer: Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypheic"), Buffer.alloc(1024)]),
      });
      await expect(page.getByRole("alert").filter({ hasText: "Sube una foto (JPG, PNG o WEBP) o un PDF." })).toBeVisible();
      expect(await comprobantesDe(p.pago_id)).toHaveLength(0);
    });

    await test.step("4. Un PDF de 6 MB se rechaza en el navegador", async () => {
      await entrada.setInputFiles({
        name: "estado-de-cuenta.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(6 * MB - 9, 0x20)]),
      });
      await expect(page.getByRole("alert").filter({ hasText: "El archivo pesa más de 5 MB." })).toBeVisible();
      expect(await comprobantesDe(p.pago_id)).toHaveLength(0);
    });

    await test.step("5. Una foto de 4032×3024 de más de 5 MB se reduce y entra en revisión", async () => {
      const foto = await imagenDeRuido(page, 4032, 3024, "image/jpeg", 0.6);
      expect(foto.length, "la foto de prueba debe pesar más de 5 MB").toBeGreaterThan(5 * MB);
      expect(dimensionesJpeg(foto)).toEqual({ ancho: 4032, alto: 3024 });
      await entrada.setInputFiles({ name: "IMG_0002.JPG", mimeType: "image/jpeg", buffer: foto });
      await expect(page.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({ timeout: 30_000 });

      const filas = await comprobantesDe(p.pago_id);
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ estado_revision: "en_revision", mime: "image/jpeg", ronda: 1 });
      expect(filas[0].tamano_bytes).toBeLessThanOrEqual(5 * MB);

      const { data, error } = await admin().storage.from("comprobantes").download(filas[0].archivo_url);
      expect(error).toBeNull();
      const guardado = new Uint8Array(await data!.arrayBuffer());
      expect(guardado.length).toBe(filas[0].tamano_bytes);
      const { ancho, alto } = dimensionesJpeg(guardado);
      expect(Math.max(ancho, alto)).toBe(2000);
      expect({ ancho, alto }).toEqual({ ancho: 2000, alto: 1500 });

      const [ped] = await consultaPg<{ estado: string }>("select estado from public.pedidos where id = $1", [p.id]);
      expect(ped.estado).toBe("por_validar");
      const avisos = await consultaPg<{ clave_idem: string; descartado_en: string | null }>(
        "select clave_idem, descartado_en from public.avisos where clave_idem = any($1::text[]) order by clave_idem",
        [[`comp:${p.pago_id}:1`, `tienda_comp:${p.pago_id}:1`]],
      );
      expect(avisos).toEqual([
        { clave_idem: `comp:${p.pago_id}:1`, descartado_en: null },
        { clave_idem: `tienda_comp:${p.pago_id}:1`, descartado_en: null },
      ]);
    });

    await test.step("6. «Reemplazar el que subí» con un PNG sustituye al anterior en la misma ronda", async () => {
      const [anterior] = await comprobantesDe(p.pago_id);
      const captura = await imagenDeRuido(page, 390, 844, "image/png", 1);
      await page.locator('input[type="file"][aria-label="Reemplazar el que subí"]').setInputFiles({
        name: "captura.png",
        mimeType: "image/png",
        buffer: captura,
      });
      await expect
        .poll(async () => (await comprobantesDe(p.pago_id)).map((c) => [c.id === anterior.id, c.estado_revision, c.ronda]), {
          timeout: 30_000,
        })
        .toEqual([
          [true, "sustituido", 1],
          [false, "en_revision", 1],
        ]);
      expect((await comprobantesDe(p.pago_id))[1].mime).toBe("image/png");
    });
  });
});

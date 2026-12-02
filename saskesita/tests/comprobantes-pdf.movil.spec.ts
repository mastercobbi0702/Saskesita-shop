/**
 * E2E · WebKit móvil (iPhone 13) abre el PDF de un comprobante desde
 * «Comprobantes» (spec pedido confiable §12 y §8.1; Global Constraints de 3i):
 * el enlace es un `<a target="_blank">` simple, la ruta del panel responde 302
 * sin caché hacia una URL firmada por 120 s y la pestaña nueva recibe el PDF
 * (WebKit puede mostrarlo o descargarlo: las dos cuentan como «abrió»).
 * Se salta sin Supabase local o sin la sesión de admin.
 */
import "./helpers/setup-ws";
import type { Download, Response } from "@playwright/test";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import { adjuntarArchivo, ESTADO_SESION, HAY_SESION_ADMIN, PDF_MINIMO, tarjetaDe } from "./helpers/panel-cobro";
import { pedir } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const FIRMADA = "/storage/v1/object/sign/comprobantes/";

test.describe("E2E · Comprobante en PDF desde Safari de iPhone", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("tocar «Ver comprobante (PDF)» abre el PDF firmado en otra pestaña", async ({ page, browserName }) => {
    test.setTimeout(90_000);
    expect(browserName).toBe("webkit");
    const v = await crearVariante({ precio: 540, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PDF_MINIMO, "application/pdf", "pdf");

    await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    const enlace = tarjetaDe(page, p.numero).getByRole("link", { name: "📄 Ver comprobante (PDF)" });
    await expect(enlace).toBeVisible();
    await expect(enlace).toHaveAttribute("target", "_blank");
    const ruta = await enlace.getAttribute("href");
    expect(ruta).toMatch(/^\/panel\/comprobantes\/[0-9a-f-]{36}\/archivo$/);
    // El HTML nunca lleva la URL firmada.
    expect(await page.content()).not.toContain(FIRMADA);

    // La ruta responde 302 sin caché a una firma de 120 s (sin seguir la redirección).
    const directa = await page.request.get(ruta!, { maxRedirects: 0 });
    expect(directa.status()).toBe(302);
    expect(directa.headers()["cache-control"]).toContain("no-store");
    const destino = new URL(directa.headers()["location"]);
    expect(destino.pathname).toContain(FIRMADA);
    const [, cuerpo] = (destino.searchParams.get("token") ?? "").split(".");
    const firma = JSON.parse(Buffer.from(cuerpo, "base64url").toString()) as { iat: number; exp: number };
    expect(firma.exp - firma.iat).toBe(120);

    // El toque abre la pestaña sin esperas intermedias; se toma la respuesta firmada o la descarga.
    const llego = new Promise<string>((resolver) => {
      page.context().on("response", (r: Response) => {
        if (r.url().includes(FIRMADA) && r.status() === 200) resolver(r.headers()["content-type"] ?? "");
      });
      page.context().on("page", (nueva) =>
        nueva.on("download", (d: Download) =>
          resolver(d.suggestedFilename().toLowerCase().endsWith(".pdf") ? "application/pdf" : d.suggestedFilename()),
        ),
      );
    });
    const [pestana] = await Promise.all([page.waitForEvent("popup"), enlace.tap()]);
    expect(pestana).toBeTruthy();
    // Con su propio tope: si no llega ni la respuesta firmada ni la descarga, falla en 20 s y dice qué faltó.
    const sinPdf = new Promise<never>((_, rechazar) =>
      setTimeout(() => rechazar(new Error("No llegó el PDF firmado ni la descarga en 20 s")), 20_000),
    );
    expect(await Promise.race([llego, sinPdf])).toContain("application/pdf");
  });
});

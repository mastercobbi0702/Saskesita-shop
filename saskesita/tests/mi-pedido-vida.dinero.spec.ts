/**
 * Sección 3 §3 y §5 · «Mi pedido» con vida: encabezado con fondo que respira
 * y la mascota «Anotando», el paso en curso palpita, «Subir comprobante» late
 * y la CLABE, el monto y el concepto se copian con un toque. Cambia
 * `datos_bancarios` de la base local y lo regresa al terminar cada prueba.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { revalidarConfig } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { limpiarTodo } from "./helpers/siembra";

// Marcador de prueba (el mismo de los planes de 3g); no es una cuenta real.
const CLABE_PRUEBA = "012180001234567890";

// B7 T5: `datos_bancarios` es global. Con `fullyParallel`, las dos pruebas caían en workers
// distintos y cada uno corría su beforeAll y su afterAll: el segundo respaldaba los datos de prueba
// que había puesto el primero y los devolvía al final, y la base se quedaba con ellos. Ahora cada
// prueba los pone y los devuelve con el candado de la configuración EXCLUSIVO (tests/fixtures.ts),
// que cubre el beforeEach y el afterEach: nadie más los lee ni los cambia a media prueba.
test.use({ configGlobal: "exclusivo" });

test.describe("E2E · «Mi pedido» con vida", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  let previo: unknown = null;

  test.beforeEach(async () => {
    previo =
      (await consultaPg<{ valor: unknown }>("select valor from public.configuracion where clave = 'datos_bancarios'"))[0]
        ?.valor ?? null;
    await consultaPg(
      `insert into public.configuracion (clave, valor) values ('datos_bancarios', $1::jsonb)
       on conflict (clave) do update set valor = excluded.valor`,
      [JSON.stringify({ banco: "Banco de prueba", clabe: CLABE_PRUEBA, titular: "Titular de prueba" })],
    );
  });
  test.afterEach(async () => {
    if (previo === null) await consultaPg("delete from public.configuracion where clave = 'datos_bancarios'");
    else
      await consultaPg("update public.configuracion set valor = $1::jsonb where clave = 'datos_bancarios'", [
        JSON.stringify(previo),
      ]);
    // B7-bis T2: la configuración pública (con los datos bancarios) se cachea con la etiqueta
    // `config`: si la página la leyó mientras estaba la CLABE de prueba, se quedaba en la caché una
    // hora y la confirmación de otra spec mostraba la de prueba. Se invalida aún dentro del candado
    // exclusivo (con CRON_SECRET en la orden, como la pasada encendida y el CI; sin él no hay ruta).
    if (process.env.CRON_SECRET) await revalidarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("esperando el pago: mascota, punto que palpita, CTA que late y copiar", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const p = await pedidoConToken();
    const [{ monto }] = await consultaPg<{ monto: string }>("select monto from public.pagos where id = $1", [p.pagoId]);
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));

    await expect(page.locator(".sk-respira")).toHaveCount(1);
    const mascota = page.locator('img[src="/adornos/mascota/saskesita-01.v1.avif"]');
    await expect(mascota).toBeVisible();
    await expect(mascota).toHaveAttribute("aria-hidden", "true");
    await expect(mascota).toHaveClass(/sk-balanceo/);
    await expect(page.locator('li[aria-current="step"] .sk-punto--vivo')).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Subir comprobante" })).toHaveClass(/sk-late/);

    for (const [que, esperado, listo] of [
      ["CLABE", CLABE_PRUEBA, "¡Copiada!"],
      ["Monto", Number(monto).toFixed(2), "¡Copiado!"],
      ["Concepto", p.numero, "¡Copiado!"],
    ] as const) {
      const fila = page.locator("dl > div").filter({ has: page.getByText(que, { exact: true }) });
      await fila.getByRole("button", { name: `Copiar ${que}` }).click();
      await expect(fila.getByRole("button")).toContainText(listo);
      await expect(fila.locator(".sk-palomita")).toHaveCount(1);
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(esperado);
    }
  });

  test("a 320 px los botones «Copiar» no se salen de la tarjeta (WCAG 1.4.10)", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    const p = await pedidoConToken();
    await page.goto(`/p/${p.token}`);
    await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const dl = page.locator("dl").filter({ has: page.getByText("CLABE", { exact: true }) });
    const caja = (await dl.boundingBox())!;
    for (const que of ["CLABE", "Monto", "Concepto"]) {
      const b = (await dl.getByRole("button", { name: `Copiar ${que}` }).boundingBox())!;
      expect(b.x + b.width, que).toBeLessThanOrEqual(caja.x + caja.width + 0.5);
    }
  });
});

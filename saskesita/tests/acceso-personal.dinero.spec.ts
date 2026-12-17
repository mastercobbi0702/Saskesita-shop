/**
 * E2E · acceso del personal (B1) contra la Supabase LOCAL.
 *
 * T4 (F13/2, F13/3, F2/9; H-B1-N2): la verificación en dos pasos de punta a
 * punta en /verificar-2fa. La pantalla pide el código, muestra los errores en
 * español, lleva al destino solo si es una ruta interna (nunca a otro dominio)
 * y deja cerrar la sesión a quien no tiene el código a la mano.
 *
 * Cada prueba crea su propia administradora con `crearAdmin()` (nunca se
 * enrola un factor en la sesión compartida de tests/.auth/admin.json), entra
 * por la pantalla con su propia IP (`nuevoContexto`) y `limpiarTodo` borra
 * todo al final, factores y sesiones incluidos.
 */
import "./helpers/setup-ws";
import type { BrowserContext, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { crearAdmin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import {
  enrolarTotp,
  entrarPorPantalla,
  nuevoContexto,
} from "./helpers/acceso";
import { limpiarTodo } from "./helpers/siembra";
import { codigoTotp, esperarVentanaNueva } from "./helpers/totp";

/**
 * Cualquier petición fuera de la tienda web se contesta aquí mismo con una
 * página falsa: si algo redirige mal, la prueba lo ve en la dirección sin que
 * el navegador salga a internet.
 */
async function soloLaTiendaWeb(
  contexto: BrowserContext,
  origen: string,
): Promise<void> {
  await contexto.route(
    (url) => url.origin !== origen,
    (ruta) =>
      ruta.fulfill({
        status: 200,
        contentType: "text/html",
        body: "<p>fuera de la tienda web</p>",
      }),
  );
}

/** Destino con segmentos de punto: al resolverlos queda «//evil.com». */
const CON_PUNTOS = encodeURIComponent("/.//evil.com");

async function escribirCodigo(page: Page, codigo: string): Promise<void> {
  await page
    .getByRole("textbox", { name: "Código de verificación" })
    .fill(codigo);
  await page.getByRole("button", { name: "Verificar" }).click();
}

test.describe("E2E · Acceso del personal", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("2FA de punta a punta: código, destino seguro y salida (F13/2, F13/3, F2/9)", async ({
    browser,
    baseURL,
  }) => {
    // Dos esperas de ventana nueva de hasta 30 s cada una.
    test.setTimeout(150_000);
    const origen = new URL(baseURL!).origin;

    // 1-2. Administradora nueva con su factor verificado por API.
    const jefa = await crearAdmin();
    const { secreto } = await enrolarTotp(jefa);

    // 3. Entra por la pantalla y el proxy le pide el código.
    const a = await nuevoContexto(browser);
    const pa = await a.newPage();
    try {
      await entrarPorPantalla(pa, jefa.email, jefa.password);
      await expect(pa).toHaveURL(`${origen}/verificar-2fa?redirect=%2Fpanel`);

      // 4. Un código equivocado da el mensaje en español, no el de Supabase.
      //    (El anunciador de rutas de Next también es un `alert`: fuera de main.)
      await escribirCodigo(pa, "000000");
      await expect(pa.getByRole("main").getByRole("alert")).toHaveText(
        "El código no es correcto o ya cambió. Escribe el que aparece ahora en tu aplicación de autenticación.",
      );

      // 5. Con el código de la ventana nueva llega al panel.
      await esperarVentanaNueva();
      await escribirCodigo(pa, codigoTotp(secreto));
      await expect(pa).toHaveURL(`${origen}/panel`, { timeout: 15_000 });

      // 5b. Ya en aal2, /verificar-2fa no pide nada: directo al destino, y un
      //     destino con segmentos de punto no sale del mismo origen.
      await soloLaTiendaWeb(a, origen);
      await pa.goto("/verificar-2fa?redirect=%2Fpanel%2Fpedidos");
      await expect(pa).toHaveURL(`${origen}/panel/pedidos`);
      await pa.goto(`/verificar-2fa?redirect=${CON_PUNTOS}`);
      await expect(pa).toHaveURL(`${origen}/panel`);
    } finally {
      await a.close();
    }

    // 6. Un destino que el navegador convertiría en «//evil.com» no saca de la
    //    tienda web: termina en /panel del mismo origen.
    const b = await nuevoContexto(browser);
    const pb = await b.newPage();
    try {
      await entrarPorPantalla(pb, jefa.email, jefa.password);
      await pb.goto("/verificar-2fa?redirect=/%09/evil.com");
      await esperarVentanaNueva();
      await escribirCodigo(pb, codigoTotp(secreto));
      await pb.waitForURL((url) => url.pathname === "/panel", {
        timeout: 15_000,
      });
      expect(new URL(pb.url()).origin).toBe(origen);
    } finally {
      await b.close();
    }

    // 7. Sin el código a la mano: «Cerrar sesión» lleva a /login y la sesión
    //    se cierra de verdad (el panel vuelve a pedir el inicio de sesión).
    const c = await nuevoContexto(browser);
    const pc = await c.newPage();
    try {
      await entrarPorPantalla(pc, jefa.email, jefa.password);
      await expect(pc).toHaveURL(/\/verificar-2fa/);
      await pc.getByRole("button", { name: "Cerrar sesión" }).click();
      await expect(pc).toHaveURL(`${origen}/login`);
      await pc.goto("/panel");
      await expect(pc).toHaveURL(/\/login\?redirect=%2Fpanel$/);
    } finally {
      await c.close();
    }

    // 8. Una clienta sin factor no se queda en /verificar-2fa. Ni al entrar
    //    por /login ni en /verificar-2fa un destino con segmentos de punto la
    //    saca de la tienda web.
    const clienta = await crearUsuario();
    const d = await nuevoContexto(browser);
    await soloLaTiendaWeb(d, origen);
    const pd = await d.newPage();
    try {
      await pd.goto(`/login?redirect=${CON_PUNTOS}`);
      await pd.getByRole("textbox", { name: "Correo" }).fill(clienta.email);
      await pd
        .getByRole("textbox", { name: "Contraseña" })
        .fill(clienta.password);
      await pd.getByRole("button", { name: "Iniciar sesión" }).click();
      await expect(pd).toHaveURL(`${origen}/cuenta`, { timeout: 15_000 });

      await pd.goto("/verificar-2fa");
      await expect(pd).toHaveURL(`${origen}/cuenta`);
      await pd.goto(`/verificar-2fa?redirect=${CON_PUNTOS}`);
      await expect(pd).toHaveURL(`${origen}/cuenta`);
    } finally {
      await d.close();
    }
  });
});

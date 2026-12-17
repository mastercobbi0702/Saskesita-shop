/**
 * E2E · acceso del personal (B1) contra la Supabase LOCAL.
 *
 * T4 (F13/2, F13/3, F2/9; H-B1-N2): la verificación en dos pasos de punta a
 * punta en /verificar-2fa. La pantalla pide el código, muestra los errores en
 * español, lleva al destino solo si es una ruta interna (nunca a otro dominio)
 * y deja cerrar la sesión a quien no tiene el código a la mano.
 *
 * T5 (F13/1, F13/2, F13/5, P-14): la página de Seguridad la abren también la
 * auxiliar y el almacén (antes los regresaba a /panel y, con ENFORCE_2FA, eso
 * era un bucle), muestra si la verificación ya está activa y no junta
 * factores sin verificar.
 *
 * Cada prueba crea su propia administradora con `crearAdmin()` (nunca se
 * enrola un factor en la sesión compartida de tests/.auth/admin.json), entra
 * por la pantalla con su propia IP (`nuevoContexto`) y `limpiarTodo` borra
 * todo al final, factores y sesiones incluidos.
 */
import "./helpers/setup-ws";
import type { BrowserContext, Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { crearAdmin, crearUsuario } from "./helpers/clientes";
import { credencialesPresentes } from "./helpers/entorno";
import {
  enrolarTotp,
  entrarPorPantalla,
  nuevoContexto,
} from "./helpers/acceso";
import { DB_URL } from "./helpers/limpieza";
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

/** Factores sin verificar de una usuaria, leídos directo de la base local. */
async function factoresSinVerificar(userId: string): Promise<number> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    const { rows } = await c.query<{ n: number }>(
      "select count(*)::int as n from auth.mfa_factors where user_id = $1 and status = 'unverified'",
      [userId],
    );
    return rows[0].n;
  } finally {
    await c.end();
  }
}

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

  test("Seguridad abre para la auxiliar y el almacén, sin rebote a /panel (F13/5)", async ({
    browser,
    baseURL,
  }) => {
    const origen = new URL(baseURL!).origin;
    for (const rol of ["auxiliar", "almacen"]) {
      const integrante = await crearAdmin(rol);
      const ctx = await nuevoContexto(browser);
      const p = await ctx.newPage();
      try {
        await entrarPorPantalla(p, integrante.email, integrante.password);
        await p.goto("/panel/seguridad/2fa");
        await expect(p).toHaveURL(`${origen}/panel/seguridad/2fa`);
        await expect(
          p.getByRole("heading", { name: "Verificación en dos pasos", level: 1 }),
        ).toBeVisible();
      } finally {
        await ctx.close();
      }
    }
  });

  test("la administradora activa la 2FA desde Seguridad y la pantalla lo muestra (F13/1-2, P-14)", async ({
    browser,
    baseURL,
  }) => {
    const origen = new URL(baseURL!).origin;
    const jefa = await crearAdmin();
    const ctx = await nuevoContexto(browser);
    const p = await ctx.newPage();
    try {
      await entrarPorPantalla(p, jefa.email, jefa.password);
      await p.goto("/panel/seguridad/2fa");
      await expect(p).toHaveURL(`${origen}/panel/seguridad/2fa`);
      await expect(
        p.getByText(
          "Protege tu cuenta del panel con un código temporal de tu aplicación de autenticación.",
        ),
      ).toBeVisible();

      // 1. «Activar» dos veces, recargando entre una y otra: no se juntan
      //    factores sin verificar.
      const activar = p.getByRole("button", { name: "Activar verificación en dos pasos" });
      await activar.click();
      await expect(p.locator("code")).toBeVisible();
      await p.reload();
      await activar.click();
      const secreto = (await p.locator("code").textContent())?.trim() ?? "";
      expect(secreto).not.toBe("");
      expect(await factoresSinVerificar(jefa.userId)).toBeLessThanOrEqual(1);

      // 2. Con el código de la aplicación de autenticación queda activada.
      await p.getByPlaceholder("000000").fill(codigoTotp(secreto));
      await p.getByRole("button", { name: "Verificar y activar" }).click();
      await expect(p.getByText(/quedó activada/)).toBeVisible();
      expect(await factoresSinVerificar(jefa.userId)).toBe(0);

      // 3. Al recargar, la pantalla dice que ya está activa y no ofrece «Activar».
      await p.reload();
      await expect(p).toHaveURL(`${origen}/panel/seguridad/2fa`);
      await expect(p.getByText("Tu verificación en dos pasos está activa")).toBeVisible();
      await expect(activar).toHaveCount(0);
    } finally {
      await ctx.close();
    }
  });
});

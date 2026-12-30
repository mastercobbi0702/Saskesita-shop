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
 * T6 (F2/3, F2/6, F10/3, F10/8, F11/2, F11/3, F12/3): cada rol cae en /panel
 * con su menú, lo que no es suyo lo regresa a /panel, la auxiliar envía y el
 * almacén ajusta existencias con su propia sesión, el login vuelve al destino
 * exacto (y nunca a otro dominio) y una baja surte efecto al recargar.
 *
 * T10 (F4/6, PANT-AUTH/6): con 2FA, la sesión que deja el enlace de
 * recuperación es aal1. /restablecer pide antes el código (regla nuestra) y
 * luego deja cambiar la contraseña. Una caracterización con supabase-js
 * comprueba que GoTrue tampoco lo deja cambiar en aal1 (`insufficient_aal`).
 *
 * T11 (F9/2): «Cerrar sesión» del panel cierra solo la sesión de ese aparato:
 * el de la barra lateral en la computadora y el de la cabecera en el celular.
 * Cada uno termina en /login y el panel vuelve a pedir el inicio de sesión;
 * salir en la computadora no saca al celular.
 *
 * D1 (F2/7, decisión del 2026-12-23): con sesión, /login y /registro llevan
 * al personal activo a /panel y a quien se dio de baja, como a la clienta, a
 * /cuenta; con la 2FA pendiente, al código.
 *
 * Cada prueba crea su propia administradora con `crearAdmin()` (nunca se
 * enrola un factor en la sesión compartida de tests/.auth/admin.json), entra
 * por la pantalla con su propia IP (`nuevoContexto`) y `limpiarTodo` borra
 * todo al final, factores y sesiones incluidos.
 */
import "./helpers/setup-ws";
import type { BrowserContext, Page, Response } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
} from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import {
  enrolarTotp,
  entrarPorPantalla,
  nuevoContexto,
} from "./helpers/acceso";
import { DB_URL } from "./helpers/limpieza";
import { aprobarPorRpc } from "./helpers/panel-cobro";
import { pedidoDe, pedir, sql } from "./helpers/pedido-y-pago";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
} from "./helpers/siembra";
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

/**
 * Las rutas por las que pasó una navegación, de la primera a la última,
 * siguiendo las redirecciones: así se ve si alguien pasó por el panel.
 */
function recorrido(respuesta: Response | null): string[] {
  const rutas: string[] = [];
  for (let r = respuesta?.request() ?? null; r; r = r.redirectedFrom()) {
    rutas.unshift(new URL(r.url()).pathname);
  }
  return rutas;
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

/** Llena el formulario de /login que ya está abierto y lo envía. */
async function llenarLogin(
  page: Page,
  email: string,
  contrasena: string,
): Promise<void> {
  await page.getByRole("textbox", { name: "Correo" }).fill(email);
  await page.getByRole("textbox", { name: "Contraseña" }).fill(contrasena);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

/** Las secciones del menú del panel (computadora), en orden alfabético. */
async function menuDelPanel(page: Page): Promise<string[]> {
  const nav = page.getByRole("navigation", { name: "Secciones del panel" });
  await expect(nav).toBeVisible();
  const nombres = await nav.locator("a > span:nth-child(2)").allTextContents();
  return nombres.map((n) => n.trim()).sort();
}

/** Cada dirección que no es del rol lo regresa a /panel (F10/3). */
async function regresanAlPanel(
  page: Page,
  origen: string,
  rutas: string[],
): Promise<void> {
  for (const ruta of rutas) {
    await page.goto(ruta);
    await expect(page, `${ruta} debe regresar a /panel`).toHaveURL(
      `${origen}/panel`,
    );
  }
}

/** Página de /panel/inventario donde sale la variante (orden por creado_en). */
async function paginaDeInventario(varianteId: string): Promise<number> {
  const [f] = await sql<{ antes: number }>(
    `select count(*)::int as antes from public.variantes
      where creado_en < (select creado_en from public.variantes where id = $1)`,
    [varianteId],
  );
  return Math.floor(f.antes / 25);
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
  test("la auxiliar: su menú, lo que no es suyo y el envío con su sesión (F2/3, F10/3, F11/2)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origen = new URL(baseURL!).origin;
    await asegurarConfig();
    const aux = await crearAdmin("auxiliar");
    const v = await crearVariante({ precio: 610, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(aux, p);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");

    const ctx = await nuevoContexto(browser);
    const pg = await ctx.newPage();
    try {
      // 1. Entra por la pantalla y cae en /panel con su menú.
      await entrarPorPantalla(pg, aux.email, aux.password);
      await expect(pg).toHaveURL(`${origen}/panel`);
      expect(await menuDelPanel(pg)).toEqual(
        ["Hoy", "Comprobantes", "Pedidos", "Mensajes", "Envíos", "Preventas"].sort(),
      );

      // 2. Catálogo, clientas, configuración y reembolsos no son suyos.
      await regresanAlPanel(pg, origen, [
        "/panel/productos",
        "/panel/clientes",
        "/panel/configuracion",
        "/panel/reembolsos",
      ]);

      // 5. Marca el pedido pagado como enviado con guía: escribe con su
      //    sesión por `pedidos_update_personal`.
      const guia = `${MARCA}-AUX`;
      await pg.goto("/panel/envios?estado=pagado");
      const tarjeta = pg
        .locator("article")
        .filter({ hasText: `Pedido #${p.numero}` });
      await expect(async () => {
        if ((await pedidoDe(p.id)).estado !== "enviado") {
          await tarjeta
            .getByRole("button", { name: /Estafeta/ })
            .click({ timeout: 2_000 });
          await tarjeta
            .getByPlaceholder(/Número de guía/)
            .fill(guia, { timeout: 2_000 });
          await tarjeta
            .getByRole("button", { name: /Marcar como enviado/ })
            .click({ timeout: 2_000 });
        }
        expect((await pedidoDe(p.id)).estado).toBe("enviado");
      }).toPass({ timeout: 30_000 });
      const enviado = await pedidoDe(p.id);
      expect(enviado.guia_tracking).toBe(guia);
      expect(enviado.paqueteria).toBe("estafeta");
    } finally {
      await ctx.close();
    }
  });

  test("el almacén: su menú, lo que no es suyo y el ajuste de existencias por RPC (F2/3, F10/3, F11/3)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    const origen = new URL(baseURL!).origin;
    const almacen = await crearAdmin("almacen");
    const nombre = `${MARCA} Existencias del almacén`;
    const v = await crearVariante({ precio: 320, stock: 4, nombre });

    const ctx = await nuevoContexto(browser);
    const pg = await ctx.newPage();
    try {
      // 1. Entra por la pantalla y cae en /panel con «Hoy · Inventario».
      await entrarPorPantalla(pg, almacen.email, almacen.password);
      await expect(pg).toHaveURL(`${origen}/panel`);
      expect(await menuDelPanel(pg)).toEqual(["Hoy", "Inventario"].sort());

      // 2. Pedidos, comprobantes, envíos y preventas no son suyos.
      await regresanAlPanel(pg, origen, [
        "/panel/pedidos",
        "/panel/validacion-pagos",
        "/panel/envios",
        "/panel/preventas",
      ]);

      // 6. Ajusta las existencias de su variante en /panel/inventario.
      const renglon = pg
        .getByRole("main")
        .getByRole("listitem")
        .filter({ hasText: nombre });
      await expect(async () => {
        await pg.goto(
          `/panel/inventario?pagina=${await paginaDeInventario(v.varianteId)}`,
        );
        await expect(renglon).toHaveCount(1, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await pg.waitForLoadState("networkidle");
      await renglon.getByRole("button", { name: "Sumar uno" }).click();
      await expect(renglon.getByText("(+1)")).toBeVisible();
      await renglon.getByRole("button", { name: "Guardar" }).click();
      await pg
        .getByRole("dialog")
        .getByRole("button", { name: "Sí, ajustar" })
        .click();
      await expect(renglon.getByText("✓ Guardado")).toBeVisible();

      // En la BD: el stock nuevo y el movimiento a su nombre (fue por la RPC).
      expect((await inventarioDe(v.varianteId)).stock_actual).toBe(5);
      const movimientos = await sql<{ delta: number; quien: string | null }>(
        `select m.delta, ua.auth_user_id::text as quien
           from public.movimientos_inventario m
           left join public.usuarios_admin ua on ua.id = m.usuario_admin_id
          where m.variante_id = $1`,
        [v.varianteId],
      );
      expect(movimientos).toEqual([{ delta: 1, quien: almacen.userId }]);

      // Al recargar, el renglón muestra el stock nuevo.
      await pg.reload();
      await expect(
        renglon
          .getByText("Stock", { exact: true })
          .locator("xpath=following-sibling::span[1]"),
      ).toHaveText("5");
    } finally {
      await ctx.close();
    }
  });

  test("al entrar vuelve al destino exacto y nunca a otro dominio (F2/6)", async ({
    browser,
    baseURL,
  }) => {
    const origen = new URL(baseURL!).origin;
    const jefa = await crearAdmin();
    const destino = "/panel/pedidos?estado=pagado";

    // Sin sesión, el panel la manda al login con el destino completo y, al
    // entrar, vuelve exactamente ahí (con la búsqueda).
    const a = await nuevoContexto(browser);
    await soloLaTiendaWeb(a, origen);
    const pa = await a.newPage();
    try {
      await pa.goto(destino);
      await expect(pa).toHaveURL(
        `${origen}/login?redirect=${encodeURIComponent(destino)}`,
      );
      await llenarLogin(pa, jefa.email, jefa.password);
      await expect(pa).toHaveURL(`${origen}${destino}`, { timeout: 15_000 });
    } finally {
      await a.close();
    }

    // Un destino que el navegador convertiría en «//evil.com» se ignora: al
    // entrar termina en /panel de la tienda web.
    const b = await nuevoContexto(browser);
    await soloLaTiendaWeb(b, origen);
    const pb = await b.newPage();
    try {
      await pb.goto("/login?redirect=/%09/evil.com");
      await llenarLogin(pb, jefa.email, jefa.password);
      await expect(pb).toHaveURL(`${origen}/panel`, { timeout: 15_000 });
    } finally {
      await b.close();
    }
  });

  test("una baja surte efecto al recargar: la auxiliar termina en /cuenta (F10/8, F12/3)", async ({
    browser,
    baseURL,
  }) => {
    const origen = new URL(baseURL!).origin;
    const aux = await crearAdmin("auxiliar");
    const ctx = await nuevoContexto(browser);
    const pg = await ctx.newPage();
    try {
      await entrarPorPantalla(pg, aux.email, aux.password);
      await expect(pg).toHaveURL(`${origen}/panel`);

      const { error } = await admin()
        .from("usuarios_admin")
        .update({ activo: false })
        .eq("auth_user_id", aux.userId);
      expect(error, error?.message).toBeNull();

      await pg.reload();
      await expect(pg).toHaveURL(`${origen}/cuenta`);
      // Tampoco entra por otra dirección del panel.
      await pg.goto("/panel/pedidos");
      await expect(pg).toHaveURL(`${origen}/cuenta`);
      // Y /login y /registro la tratan como clienta: directo a /cuenta, sin
      // pasar por el panel (D1).
      for (const ruta of ["/login", "/registro"]) {
        expect(recorrido(await pg.goto(ruta)), ruta).toEqual([ruta, "/cuenta"]);
      }
    } finally {
      await ctx.close();
    }
  });

  test("cerrar sesión en el panel: barra lateral en la computadora y cabecera en el celular, solo en ese aparato (F9/2, T11)", async ({
    browser,
    baseURL,
  }) => {
    const origen = new URL(baseURL!).origin;
    const jefa = await crearAdmin();

    const compu = await nuevoContexto(browser);
    const celular = await nuevoContexto(browser);
    try {
      // 1. Sesión en la computadora y en el celular.
      const pc = await compu.newPage();
      await entrarPorPantalla(pc, jefa.email, jefa.password);
      await expect(pc).toHaveURL(`${origen}/panel`);

      const pm = await celular.newPage();
      await pm.setViewportSize({ width: 390, height: 844 });
      await entrarPorPantalla(pm, jefa.email, jefa.password);
      await expect(pm).toHaveURL(`${origen}/panel`);

      // 2. Computadora: «Cerrar sesión» de la barra lateral (el de la
      //    cabecera está oculto en pantallas anchas).
      const salirCompu = pc.getByRole("button", { name: "Cerrar sesión" });
      await expect(salirCompu).toHaveCount(1);
      await salirCompu.click();
      await expect(pc).toHaveURL(`${origen}/login`, { timeout: 15_000 });
      await pc.goto("/panel");
      await expect(pc).toHaveURL(/\/login\?redirect=%2Fpanel$/);

      // 3. El celular sigue en el panel: salir en la computadora no lo sacó.
      await pm.reload();
      await expect(pm).toHaveURL(`${origen}/panel`);

      // 4. Celular: el botón de la cabecera (la barra lateral no se ve).
      const salirCelular = pm.getByRole("button", { name: "Cerrar sesión" });
      await expect(salirCelular).toHaveCount(1);
      await salirCelular.click();
      await expect(pm).toHaveURL(`${origen}/login`, { timeout: 15_000 });
      await pm.goto("/panel");
      await expect(pm).toHaveURL(/\/login\?redirect=%2Fpanel$/);
    } finally {
      await compu.close();
      await celular.close();
    }
  });

  test("con 2FA, cambiar la contraseña desde el enlace pide antes el código (F4/6, T10)", async ({
    browser,
    baseURL,
  }) => {
    // Una espera de ventana nueva de hasta 30 s.
    test.setTimeout(90_000);
    const origen = new URL(baseURL!).origin;
    const jefa = await crearAdmin();
    const { secreto } = await enrolarTotp(jefa);
    const nueva = "OtraClave5678!";

    const { data, error } = await admin().auth.admin.generateLink({
      type: "recovery",
      email: jefa.email,
    });
    expect(error).toBeNull();
    const h = data.properties?.hashed_token ?? "";
    expect(h).not.toBe("");

    const ctx = await nuevoContexto(browser);
    const p = await ctx.newPage();
    try {
      // 1. El enlace deja una sesión aal1: /restablecer la manda al código.
      await p.goto(`/auth/callback?token_hash=${h}&type=recovery`);
      await expect(p).toHaveURL(
        `${origen}/verificar-2fa?redirect=%2Frestablecer`,
      );

      // 2. Escribe el código y vuelve a /restablecer.
      await esperarVentanaNueva();
      await escribirCodigo(p, codigoTotp(secreto));
      await expect(p).toHaveURL(`${origen}/restablecer`, { timeout: 15_000 });

      // 3. Cambia la contraseña y llega a /login?reset=ok.
      await p.getByLabel("Contraseña", { exact: true }).fill(nueva);
      await p.getByLabel("Confirmar contraseña").fill(nueva);
      await p.getByRole("button", { name: "Guardar contraseña" }).click();
      await expect(p).toHaveURL(`${origen}/login?reset=ok`, {
        timeout: 15_000,
      });
      await expect(p.getByText(/¡Contraseña actualizada!/)).toBeVisible();
    } finally {
      await ctx.close();
    }

    // La nueva contraseña entra.
    const { error: errNueva } = await anonimo().auth.signInWithPassword({
      email: jefa.email,
      password: nueva,
    });
    expect(errNueva).toBeNull();
  });

  test("caracterización: GoTrue no deja cambiar la contraseña en aal1 con factor (T10)", async () => {
    const jefa = await crearAdmin();
    await enrolarTotp(jefa);

    // Sesión nueva solo con contraseña: aal1, con el código pendiente.
    const sb = anonimo();
    const { error: errEntrar } = await sb.auth.signInWithPassword({
      email: jefa.email,
      password: jefa.password,
    });
    expect(errEntrar).toBeNull();
    const { data: aal } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
    expect(aal).toMatchObject({ currentLevel: "aal1", nextLevel: "aal2" });

    const { error } = await sb.auth.updateUser({ password: "OtraClave5678!" });
    expect(error?.code).toBe("insufficient_aal");
  });

  test("con sesión, /login y /registro llevan a cada rol del personal a /panel, sin bucle (F2/7, D1)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const origen = new URL(baseURL!).origin;

    // Ya dentro, el personal sin código pendiente vuelve al panel desde las
    // dos (decisión del 2026-12-23); la clienta sigue yendo a /cuenta
    // (cuenta.cliente.spec.ts). Un destino que saldría de la tienda web se
    // descarta y también termina en /panel.
    for (const rol of ["administradora", "auxiliar", "almacen"]) {
      const integrante = await crearAdmin(rol);
      const ctx = await nuevoContexto(browser);
      await soloLaTiendaWeb(ctx, origen);
      const p = await ctx.newPage();
      try {
        await entrarPorPantalla(p, integrante.email, integrante.password);
        await expect(p).toHaveURL(`${origen}/panel`);
        for (const ruta of ["/login", "/registro", `/login?redirect=${CON_PUNTOS}`]) {
          const inicio = new URL(ruta, origen).pathname;
          expect(recorrido(await p.goto(ruta)), `${rol} en ${ruta}`).toEqual([inicio, "/panel"]);
          await expect(p).toHaveURL(`${origen}/panel`);
          await expect(
            p.getByRole("heading", { name: "Hoy", level: 1 }),
          ).toBeVisible();
        }
      } finally {
        await ctx.close();
      }
    }
  });

  test("con la 2FA pendiente, /login y /registro llevan al código (F2/7)", async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(60_000);
    const origen = new URL(baseURL!).origin;

    // aal1 con un factor verificado: las dos mandan a /verificar-2fa.
    const jefa = await crearAdmin();
    await enrolarTotp(jefa);
    const ctx = await nuevoContexto(browser);
    await soloLaTiendaWeb(ctx, origen);
    const p = await ctx.newPage();
    try {
      await entrarPorPantalla(p, jefa.email, jefa.password);
      await expect(p).toHaveURL(`${origen}/verificar-2fa?redirect=%2Fpanel`);
      for (const ruta of ["/login", "/registro"]) {
        await p.goto(ruta);
        await expect(p, ruta).toHaveURL(`${origen}/verificar-2fa`);
        await expect(
          p.getByRole("textbox", { name: "Código de verificación" }),
        ).toBeVisible();
      }
    } finally {
      await ctx.close();
    }
  });
});

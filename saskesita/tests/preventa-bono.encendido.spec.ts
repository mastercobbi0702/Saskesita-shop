/**
 * B7 T8 · Preventas 5: el 10 % extra cuando el proveedor cancela (docs/legal §3.2: «Si el proveedor
 * la cancela: eliges reembolso de lo que pagaste o saldo a favor con 10 % extra»), de punta a punta y
 * con la tienda encendida. Antes solo se probaba forzando `bono_activo` dentro de una transacción.
 *  1. Con el bono activo en la configuración, la dueña pulsa «Cancelar la preventa a todas».
 *  2. La clienta (con cuenta y su sesión) abre «Mi pedido»: «Tienes $X a tu favor por la cancelación
 *     del proveedor» y «Saldo a favor en la tienda (con 10 % extra)».
 *  3. Elige el saldo a favor: lo recibe con el 10 % sobre lo que pagó por la pieza (nunca sobre el
 *     envío) y lo ve en «Mis preventas y saldo».
 * El bono es una clave global de la configuración: la prueba la cambia con el candado exclusivo y la
 * devuelve al terminar. La bandeja de avisos queda en pausa (encenderTienda): no sale ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/preventa-bono.encendido.spec.ts
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { apartar, crearPreventaProducto, verificar } from "./helpers/fila";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (R14); la clienta, en un contexto aparte
// con su propia sesión. El bono es configuración global: candado exclusivo (tests/fixtures.ts).
test.use({ storageState: ESTADO_SESION, configGlobal: "exclusivo" });

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
const PRECIO = 1000;
const ANTICIPO = 500; // 50 %
const MOTIVO = "El fabricante canceló la producción";

test.describe("E2E · el 10 % extra de la preventa cancelada por el proveedor (B7 T8)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  let bonoAntes: unknown;
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin();
  });
  test.beforeEach(async () => {
    // Dentro de la prueba (candado exclusivo tomado): nadie más lee la configuración a medias.
    [{ valor: bonoAntes }] = await consultaPg<{ valor: unknown }>(
      "select valor from public.configuracion where clave = 'compensaciones_preventa'",
    );
    await consultaPg(
      `update public.configuracion set valor = valor || '{"bono_activo": true, "bono_pct": 10}'::jsonb
        where clave = 'compensaciones_preventa'`,
    );
  });
  test.afterEach(async () => {
    await consultaPg("update public.configuracion set valor = $1::jsonb where clave = 'compensaciones_preventa'", [
      JSON.stringify(bonoAntes),
    ]);
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("se ve en «Mi pedido» y se recibe al elegir saldo a favor", async ({ page, browser }) => {
    test.setTimeout(180_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const u = await crearUsuario();
    const p = await crearPreventaProducto({ precio: PRECIO });
    const pedido = await apartar(p.varianteId, 1, { sb: u.sb, email: u.email });
    await verificar(jefa, pedido);
    const [{ nombre }] = await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [
      p.productoId,
    ]);

    await test.step("1. La dueña cancela la preventa a todas por el proveedor", async () => {
      await page.goto(`/panel/preventas/${p.productoId}`);
      await page.getByLabel("Motivo (queda en la bitácora)").fill(MOTIVO);
      await page.getByRole("button", { name: "Cancelar la preventa a todas" }).click();
      const dialogo = page.locator("dialog[data-confirmacion][open]");
      await expect(dialogo).toContainText("le llega su opción de compensación");
      await dialogo.getByLabel(`Escribe «${nombre}» para confirmar`).fill(nombre);
      await dialogo.locator("[data-confirmar]").click();
      await expect
        .poll(
          async () =>
            (
              await consultaPg<{ bono: number }>(
                "select bono_pct::float8 as bono from public.compensaciones where pedido_id = $1 and causa = 'proveedor'",
                [pedido.id],
              )
            )[0]?.bono ?? null,
          { timeout: 20_000 },
        )
        .toBe(10);
    });

    const [comp] = await consultaPg<{ id: string; base: number; envio: number }>(
      `select c.id, (c.monto_de_pago + c.monto_de_saldo)::float8 as base, p.envio_costo::float8 as envio
         from public.compensaciones c join public.pedidos p on p.id = c.pedido_id
        where c.pedido_id = $1 and c.causa = 'proveedor'`,
      [pedido.id],
    );
    // Revisión de T8: la base es TODO lo que pagó (anticipo + envío) y el 10 % va solo sobre el anticipo,
    // nunca sobre el envío. Con el envío en la base, un 10 % sobre la base daría otra cifra y se vería.
    expect(comp.envio).toBeGreaterThan(0);
    expect(comp.base).toBe(ANTICIPO + comp.envio);
    const conBono = comp.base + ANTICIPO * 0.1;
    expect(conBono).not.toBe(comp.base * 1.1);

    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    await entrarPorPantalla(clienta, u.email, u.password);

    await test.step("2. «Mi pedido» lo dice: lo que tiene a su favor y el 10 % extra del saldo a favor", async () => {
      await clienta.goto(`/pedido/${pedido.numero}`);
      await expect(clienta.getByText(`Tienes ${mxn(comp.base)} a tu favor por la cancelación del proveedor`)).toBeVisible();
      await expect(clienta.getByText("Saldo a favor en la tienda (con 10 % extra)")).toBeVisible();
      // El reembolso es lo que pagó, sin el extra.
      await expect(clienta.getByText("Reembolso a mi cuenta bancaria", { exact: true })).toBeVisible();
    });

    await test.step("3. Elige saldo a favor: lo recibe con el 10 % y lo ve en su cuenta", async () => {
      await clienta.getByRole("radio", { name: /Saldo a favor en la tienda/ }).check();
      await clienta.getByRole("button", { name: "Continuar" }).click();
      // Revisión de T8: la elección recarga «Mi pedido»; la confirmación la pinta la base, con el 10 %.
      await expect(clienta.getByText(`Pasamos ${mxn(conBono)} a tu saldo a favor.`)).toBeVisible({ timeout: 20_000 });
      await expect(clienta.getByText("¿Cómo quieres recibirlo?")).toHaveCount(0);
      const [credito] = await consultaPg<{ estado: string; monto_credito: number; saldo: number; origen: string }>(
        `select c.estado, c.monto_credito::float8 as monto_credito, s.monto::float8 as saldo, s.origen::text as origen
           from public.compensaciones c join public.saldos_a_favor s on s.id = c.saldo_id where c.id = $1`,
        [comp.id],
      );
      expect(credito).toEqual({ estado: "credito_emitido", monto_credito: conBono, saldo: conBono, origen: "otro" });

      await clienta.goto("/cuenta/preventas");
      await expect(clienta.getByText("Saldo a favor disponible").locator("..")).toContainText(mxn(conBono));
    });
    await contexto.close();
  });
});

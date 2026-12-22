/**
 * B4 T11 · El camino real del panel hasta «Entregado», con la tienda encendida
 * (inv:postventa/F1/5, /6 y /8; inv:panel/P4/6 y /7; inv:faltantes/FX-01/8). Hasta aquí
 * ninguna E2E pulsaba «→ En reparto», «→ Entregado» ni «Ya lo recibí».
 *  1. Pedido por transferencia pagado. En `/panel/pedidos/<id>`: «→ En preparación»,
 *     paquetería y guía con «Marcar como enviado», «→ En reparto» y «→ Entregado».
 *     En la base: `entregado`, `entregado_en` de hace menos de un minuto (lo fija
 *     `trg_pedidos_origen_cancelacion`, 0036) y los avisos preparando, enviado, en_camino y
 *     entregado vivos (con la tienda apagada nacerían descartados). En «Mi pedido»,
 *     «Puedes devolverlo hasta el …» con `_devolver_hasta(entregado_en)`.
 *  2. Pedido enviado: la clienta pulsa «Ya lo recibí» en «Mi pedido». En la base:
 *     `entregado` con `entregado_en` y sin aviso `entregado`, ni vivo ni descartado
 *     (`confirmar_recibido` pone `aviso_especifico='on'`: la clienta ya lo sabe). «Mi pedido»
 *     marca «Entregado» como el paso actual, con su fecha, y dice hasta cuándo devolverlo (B4-bis T19).
 * La bandeja de avisos queda en pausa (encenderTienda): no se manda ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/postventa-entrega.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { fechaHoraCentro } from "../src/lib/plazos/formato";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { esperarRecarga } from "./helpers/recarga-panel";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión (`nuevoContexto`), por su enlace privado.
test.use({ storageState: ESTADO_SESION });

const ACEPTA = { acepta_terminos: true, acepta_privacidad: true };
const GUIA = "GUIA-B4T11";
const AVISOS_DEL_CAMINO = ["en_camino", "entregado", "enviado", "preparando"];

interface PedidoLeido {
  estado: string;
  paqueteria: string | null;
  guia_tracking: string | null;
  entregado_en: Date | null;
  reciente: boolean | null;
  hasta: Date | null;
}

/** Estado, guía y entrega; `reciente` y `hasta` con el reloj de la BD (puede ir atrás del de la Mac). */
async function leer(pedidoId: string): Promise<PedidoLeido> {
  const [f] = await consultaPg<PedidoLeido>(
    `select estado::text as estado, paqueteria::text as paqueteria, guia_tracking, entregado_en,
            entregado_en between now() - interval '1 minute' and now() as reciente,
            public._devolver_hasta(entregado_en) as hasta
       from public.pedidos where id = $1`,
    [pedidoId],
  );
  return f;
}

/** Avisos vivos (sin descartar) del pedido, por tipo. */
async function avisosVivos(pedidoId: string): Promise<Record<string, number>> {
  const filas = await consultaPg<{ tipo: string; n: number }>(
    `select tipo, count(*)::int as n from public.avisos
      where pedido_id = $1 and descartado_en is null group by tipo`,
    [pedidoId],
  );
  return Object.fromEntries(filas.map((f) => [f.tipo, f.n]));
}

/** Pulsa un botón hasta que pase lo esperado (el clic puede caer antes de hidratar). */
async function pulsarHasta(boton: Locator, listo: () => Promise<boolean>): Promise<void> {
  await expect(async () => {
    if (!(await listo())) await boton.click({ timeout: 2_000 });
    expect(await listo()).toBe(true);
  }).toPass({ timeout: 30_000 });
}

/** La sección «Acciones» del detalle del pedido (PanelAccionesPedido). */
const acciones = (page: Page) =>
  page.locator("section").filter({ has: page.getByRole("heading", { name: "Acciones", exact: true }) });

test.describe("E2E · el camino del panel hasta «Entregado» y «Ya lo recibí» (B4 T11)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  /** Pedido de contado por transferencia, de una pieza, ya pagado. */
  async function pedidoPagado(): Promise<PedidoCreado & { token: string }> {
    const v = await crearVariante({ precio: 350, stock: 3 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA });
    await aprobarPorRpc(jefa, p);
    expect((await leer(p.id)).estado).toBe("pagado");
    return { ...p, token: p.respuesta.token as string };
  }

  test("1 · en el panel: preparación, guía, en reparto y entregado; «Mi pedido» dice hasta cuándo devolverlo", async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    await aceptarConfirmaciones(page);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const p = await pedidoPagado();
    const estado = async () => (await leer(p.id)).estado;

    await page.goto(`/panel/pedidos/${p.id}`);
    await page.waitForLoadState("networkidle");
    const zona = acciones(page);

    // Cada paso espera la recarga dura con que termina la acción (bug de Next #86055): la base cambia
    // antes de que llegue, y el paso siguiente podía caer en la página vieja, que al responder la acción
    // vuelve a habilitar sus botones con el estado de antes («→ Entregado» con `desde` «enviado»: la
    // base responde ERROR_PEDIDO_CAMBIO y solo el reintento lo salvaba).
    await test.step("«→ En preparación»", async () => {
      await esperarRecarga(page, () =>
        pulsarHasta(zona.getByRole("button", { name: "→ En preparación" }), async () => (await estado()) === "en_preparacion"),
      );
    });

    await test.step("Paquetería y guía con «Marcar como enviado»", async () => {
      // Se repite entero en cada intento: escrito antes de hidratar, React borraría la guía.
      await esperarRecarga(page, () =>
        expect(async () => {
          if ((await estado()) !== "enviado") {
            await zona.getByRole("button", { name: /Estafeta/ }).click({ timeout: 2_000 });
            await zona.getByPlaceholder("Número de guía de la paquetería…").fill(GUIA, { timeout: 2_000 });
            await zona.getByRole("button", { name: "Marcar como enviado" }).click({ timeout: 2_000 });
          }
          expect(await estado()).toBe("enviado");
        }).toPass({ timeout: 30_000 }),
      );
      expect(await leer(p.id)).toMatchObject({ paqueteria: "estafeta", guia_tracking: GUIA });
    });

    await test.step("«→ En reparto» y «→ Entregado»", async () => {
      await esperarRecarga(page, () =>
        pulsarHasta(zona.getByRole("button", { name: "→ En reparto" }), async () => (await estado()) === "en_reparto"),
      );
      await esperarRecarga(page, () =>
        pulsarHasta(zona.getByRole("button", { name: "→ Entregado" }), async () => (await estado()) === "entregado"),
      );
      // Tras la recarga propia del panel: ya no admite más cambios.
      await expect(zona).toContainText("no admite más cambios de estado", { timeout: 15_000 });
    });

    const fin = await leer(p.id);
    await test.step("En la base: la fecha de entrega y los avisos vivos", async () => {
      expect(fin.estado).toBe("entregado");
      expect(fin.entregado_en, "lo fija trg_pedidos_origen_cancelacion").not.toBeNull();
      expect(fin.reciente, "entregado_en dentro del último minuto").toBe(true);
      const vivos = await avisosVivos(p.id);
      for (const tipo of AVISOS_DEL_CAMINO) expect(vivos[tipo], tipo).toBe(1);
    });

    await test.step("En «Mi pedido»: hasta cuándo puede devolverlo", async () => {
      const contexto = await nuevoContexto(browser);
      const clienta = await contexto.newPage();
      await clienta.goto(`/p/${p.token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const principal = clienta.getByRole("main");
      await expect(principal).toContainText(`Puedes devolverlo hasta el ${fechaHoraCentro(fin.hasta!.toISOString())}`);
      await expect(principal.getByRole("button", { name: "Ya lo recibí" })).toHaveCount(0);
      await contexto.close();
    });
  });

  test("2 · la clienta pulsa «Ya lo recibí» con el pedido enviado: entregado y sin aviso «entregado»", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const p = await pedidoPagado();
    await consultaPg("update public.pedidos set estado = 'enviado', guia_tracking = $2 where id = $1", [p.id, GUIA]);
    expect((await avisosVivos(p.id)).enviado, "los avisos sí se encolan").toBe(1);

    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    await clienta.goto(`/p/${p.token}`);
    await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    await clienta.waitForLoadState("networkidle");
    const principal = clienta.getByRole("main");

    await pulsarHasta(
      principal.getByRole("button", { name: "Ya lo recibí" }),
      async () => (await leer(p.id)).estado === "entregado",
    );

    const fin = await leer(p.id);
    expect(fin.entregado_en).not.toBeNull();
    expect(fin.reciente, "entregado_en dentro del último minuto").toBe(true);
    expect((await avisosVivos(p.id)).entregado, "confirmar_recibido no encola el aviso").toBeUndefined();
    // B4-bis T19: con `aviso_especifico='on'` el aviso «entregado» ni siquiera nace (ni vivo ni descartado).
    const [{ entregados }] = await consultaPg<{ entregados: number }>(
      "select count(*)::int as entregados from public.avisos where pedido_id = $1 and tipo = 'entregado'",
      [p.id],
    );
    expect(entregados, "ningún aviso «entregado», ni descartado").toBe(0);
    // El refresco de «Mi pedido»: ya sin el botón y con hasta cuándo puede devolverlo.
    await expect(principal).toContainText(`Puedes devolverlo hasta el ${fechaHoraCentro(fin.hasta!.toISOString())}`, {
      timeout: 15_000,
    });
    await expect(principal.getByRole("button", { name: "Ya lo recibí" })).toHaveCount(0);
    // B4-bis T19: la línea de tiempo marca «Entregado» como el paso actual, con su fecha.
    const paso = principal.locator('[aria-current="step"]');
    await expect(paso).toContainText("Entregado");
    await expect(paso.locator("time")).toHaveCount(1);
    await contexto.close();
  });
});

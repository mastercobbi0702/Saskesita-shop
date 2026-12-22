/**
 * B7-bis T5 · Preventas con la tienda encendida, de la pantalla a la base (inv:preventas y faltantes):
 *  - PV-04/7 y PV-02/3: «Avísame si se libera un lugar» desde la ficha; la dueña sube el cupo en el
 *    editor y el aviso se encola una sola vez.
 *  - PV-04/7 y PV-02/3: «Avísame si abren más» desde la ficha; reabrir con el cupo lleno no avisa,
 *    «Cerrar ahora» tampoco, y reabrir con lugar avisa una sola vez.
 *  - FX-03/1: una clienta con 6 preventas con anticipo esperando meses: con el reloj de la base y
 *    los procesos automáticos por su ruta real, nada vence ni se cobra de más; «Mis preventas y
 *    saldo» y la fila del panel lo muestran bien.
 * «Avísame» solo existe con la tienda encendida (S21). La bandeja de avisos queda en pausa
 * (encenderTienda): los avisos se encolan vivos y no sale ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/preventa-recorrido.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { APIRequestContext, Browser, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { apartar, crearPreventaProducto, verificar, type PreventaProducto } from "./helpers/fila";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import type { PedidoCreado } from "./helpers/pedido-y-pago";
import { fechaCentro } from "./helpers/preventas-bd";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { mxn } from "./helpers/simulacion";
import { fechaCorta } from "../src/lib/fecha-corta";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora (R14); la clienta, en un contexto aparte con su IP.
test.use({ storageState: ESTADO_SESION });

const slugDe = async (productoId: string) =>
  (await consultaPg<{ slug: string }>("select slug from public.productos where id = $1", [productoId]))[0].slug;
const nombreDe = async (productoId: string) =>
  (await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [productoId]))[0].nombre;

/** El proceso, como lo llama el cron de Vercel. */
async function proceso(request: APIRequestContext, ruta: string): Promise<void> {
  const r = await request.get(ruta, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
    timeout: 60_000,
  });
  expect(r.status(), `${ruta}: ${await r.text()}`).toBe(200);
}

/** La clienta se apunta desde la ficha, en su propio navegador; devuelve el id de la suscripción. */
async function apuntarse(
  browser: Browser,
  pv: PreventaProducto,
  formulario: "Avísame si se libera un lugar" | "Avísame si abren más",
  correo: string,
): Promise<string> {
  const contexto = await nuevoContexto(browser);
  try {
    const page = await contexto.newPage();
    await page.goto(`/producto/${await slugDe(pv.productoId)}`);
    const form = page.getByRole("form", { name: formulario });
    await form.getByLabel(formulario).fill(correo);
    await form.getByRole("button", { name: "Avísame" }).click();
    const cuando = formulario === "Avísame si abren más" ? "si abren más lugares" : "si se libera un lugar";
    await expect(page.getByRole("status").filter({ hasText: "¡Listo!" })).toHaveText(
      `¡Listo! Te escribimos una sola vez ${cuando}: ${await nombreDe(pv.productoId)}.`,
    );
  } finally {
    await contexto.close();
  }
  const tipo = formulario === "Avísame si abren más" ? "preventa_reabre" : "preventa_lugar";
  const [a] = await consultaPg<{ id: string }>(
    "select id from public.avisame where producto_id = $1 and email = $2 and tipo = $3",
    [pv.productoId, correo, tipo],
  );
  expect(a, "la suscripción quedó en la base").toBeTruthy();
  return a.id;
}

/** Avisos «avisame_disponible» encolados para esa suscripción. */
async function avisosDe(avisameId: string): Promise<number> {
  const [r] = await consultaPg<{ n: number }>(
    "select count(*)::int as n from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1",
    [avisameId],
  );
  return r.n;
}

/**
 * «Una sola vez»: con el aviso en la bandeja (vivo, sin enviar), otro lugar no encola otro; ya
 * enviado (la bandeja marca `avisado_en`), tampoco. El envío se simula como lo deja la bandeja.
 */
async function unaSolaVez(page: Page, productoId: string, avisameId: string): Promise<void> {
  const [vivo] = await consultaPg<{ para: string; vivo: boolean }>(
    `select para, enviado_en is null and descartado_en is null as vivo
       from public.avisos where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1`,
    [avisameId],
  );
  expect(vivo).toEqual({ para: "clienta", vivo: true });
  await editar(page, productoId, { cupo: "3" });
  expect(await avisosDe(avisameId)).toBe(1);

  await consultaPg(
    "update public.avisos set enviado_en = now() where tipo = 'avisame_disponible' and datos->>'avisame_id' = $1",
    [avisameId],
  );
  const [s] = await consultaPg<{ avisado: boolean }>(
    "select avisado_en is not null as avisado from public.avisame where id = $1",
    [avisameId],
  );
  expect(s.avisado).toBe(true);
  await editar(page, productoId, { cupo: "4" });
  expect(await avisosDe(avisameId)).toBe(1);
}

/** Cambia cupo o cierre en el editor y guarda, como la dueña. */
async function editar(page: Page, productoId: string, campos: { cupo?: string; cierre?: string }): Promise<void> {
  await page.goto(`/panel/productos/${productoId}/editar`);
  if (campos.cupo !== undefined) await page.getByLabel("Cupo (piezas)").fill(campos.cupo);
  if (campos.cierre !== undefined) await page.getByLabel("Cierre de la preventa (hora del Centro)").fill(campos.cierre);
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await page.waitForURL("**/panel/productos");
}

test.describe("E2E · preventas con la tienda encendida (B7-bis T5)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("PV-04/7 y PV-02/3: «Avísame si se libera un lugar» desde la ficha; subir el cupo en el editor avisa una sola vez", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    const pv = await crearPreventaProducto({ cupo: 1 });
    await apartar(pv.varianteId);
    const id = await apuntarse(browser, pv, "Avísame si se libera un lugar", `${MARCA}-lugar@saskesita.test`);
    expect(await avisosDe(id)).toBe(0);

    await editar(page, pv.productoId, { cupo: "2" });
    await expect.poll(() => avisosDe(id), { timeout: 10_000 }).toBe(1);
    await unaSolaVez(page, pv.productoId, id);
  });

  test("PV-04/7 y PV-02/3: «Avísame si abren más»: ni reabrir con el cupo lleno ni «Cerrar ahora» avisan; reabrir con lugar, una vez", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const pv = await crearPreventaProducto({ cupo: 1, cierreEn: new Date(Date.now() + 3_600_000).toISOString() });
    await apartar(pv.varianteId);
    // Ya cerró (como si su hora hubiera pasado): la ficha ofrece «Avísame si abren más».
    await consultaPg("update public.productos set preventa_cierre_en = now() - interval '1 minute' where id = $1", [
      pv.productoId,
    ]);
    const id = await apuntarse(browser, pv, "Avísame si abren más", `${MARCA}-reabre@saskesita.test`);
    expect(await avisosDe(id)).toBe(0);

    // La reabre en el editor, pero el cupo sigue lleno: todavía no se puede apartar.
    await editar(page, pv.productoId, { cierre: `${fechaCentro(5)}T18:00` });
    expect(await avisosDe(id)).toBe(0);

    // «Cerrar ahora» en Preventas: tampoco avisa «se abrió».
    await page.goto(`/panel/preventas/${pv.productoId}`);
    await expect(async () => {
      await page.getByRole("button", { name: "Cerrar ahora" }).click({ timeout: 2_000 });
      await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    // La acción termina con la recarga dura del panel (useAccionPanel, bug de Next #86055): hasta que
    // llega, el editor de abajo se cruzaba con ella y su goto salía cortado («interrupted by another
    // navigation»), aunque la base ya dijera «cerrada». Ya recargada, no ofrece «Cerrar ahora».
    await expect(page.getByRole("button", { name: "Cerrar ahora" })).toHaveCount(0, { timeout: 15_000 });
    await expect
      .poll(
        async () =>
          (
            await consultaPg<{ cerrada: boolean }>(
              "select preventa_cierre_en <= now() as cerrada from public.productos where id = $1",
              [pv.productoId],
            )
          )[0].cerrada,
        { timeout: 15_000 },
      )
      .toBe(true);
    expect(await avisosDe(id)).toBe(0);

    // La reabre con un lugar más: ahora sí se le avisa, una sola vez.
    await editar(page, pv.productoId, { cupo: "2", cierre: `${fechaCentro(5)}T18:00` });
    await expect.poll(() => avisosDe(id), { timeout: 10_000 }).toBe(1);
    await unaSolaVez(page, pv.productoId, id);
  });

  test("FX-03/1: 6 preventas con anticipo esperando meses: nada vence ni se cobra de más, y la cuenta y el panel lo muestran", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(300_000);
    const u = await crearUsuario();
    const casos: { pv: PreventaProducto; p: PedidoCreado; precio: number }[] = [];
    for (let i = 0; i < 6; i++) {
      const precio = 1000 + 100 * i; // anticipo del 50 %
      const pv = await crearPreventaProducto({ precio });
      const p = await apartar(pv.varianteId, 1, { sb: u.sb, email: u.email });
      await verificar(jefa, p);
      casos.push({ pv, p, precio });
    }
    const ids = casos.map((c) => c.p.id);

    // Las apartó hace 5 meses: sus pedidos y pagos se corren 150 días hacia atrás en el reloj de la
    // base (los comprobantes son inmutables y no cuentan para ningún plazo). La fecha prometida de
    // llegada sigue adelante (llegan el mes que entra o el otro).
    await consultaPg(
      "update public.pedidos set creado_en = creado_en - interval '150 days' where id = any ($1::uuid[])",
      [ids],
    );
    await consultaPg(
      `update public.pagos set creado_en = creado_en - interval '150 days', vence_en = vence_en - interval '150 days'
        where pedido_id = any ($1::uuid[])`,
      [ids],
    );

    /** Lo que importa de sus pedidos: estado, montos, pagos, compensaciones y avisos. */
    const foto = () =>
      consultaPg(
        `select pe.numero, pe.estado::text as estado, pe.total::float8 as total, pe.envio_costo::float8 as envio,
                (select jsonb_agg(jsonb_build_object('anticipo', i.anticipo_monto, 'saldo', i.saldo_monto,
                                                     'cancelado', i.cancelado_en is not null,
                                                     'llegada', i.llegada_registrada_en is not null,
                                                     'apartadas', i.piezas_apartadas) order by i.id)
                   from public.pedido_items i where i.pedido_id = pe.id) as renglones,
                (select jsonb_agg(jsonb_build_object('concepto', g.concepto, 'estado', g.estado, 'monto', g.monto,
                                                     'cerrado', g.cerrado_en is not null) order by g.creado_en)
                   from public.pagos g where g.pedido_id = pe.id) as pagos,
                (select count(*)::int from public.compensaciones k where k.pedido_id = pe.id) as compensaciones,
                (select coalesce(jsonb_agg(a.tipo order by a.tipo, a.clave_idem), '[]'::jsonb)
                   from public.avisos a where a.pedido_id = pe.id) as avisos
           from public.pedidos pe where pe.id = any ($1::uuid[]) order by pe.numero`,
        [ids],
      );
    const saldosDeElla = async () =>
      (
        await consultaPg<{ n: number }>(
          "select count(*)::int as n from public.saldos_a_favor where cliente_id = (select id from public.clientes where auth_user_id = $1)",
          [u.userId],
        )
      )[0].n;
    const antes = await foto();
    expect(antes).toHaveLength(6);

    // Pasan los procesos de cada hora y de cada día, por su ruta real y por pg_cron.
    await proceso(request, "/api/cron/liberar-reservas");
    await proceso(request, "/api/cron/vencer-anticipos");
    await consultaPg("select public.programar_recordatorios()");
    await consultaPg("select public.liberar_reservas_vencidas()");
    await consultaPg("select public.vencer_anticipos_preventa()");
    await consultaPg("select public.detectar_preventas_retrasadas()");
    await consultaPg("select public.mantenimiento_diario()");

    // Nada cambió: siguen apartadas, sin saldo por cobrar, sin pena, sin compensación y sin avisos nuevos.
    expect(await foto()).toEqual(antes);
    expect(await saldosDeElla()).toBe(0);
    const cobros = await consultaPg<{ numero: string; aprobado: number; debido: number; abiertos: number }>(
      `select pe.numero,
              (select sum(g.monto) from public.pagos g where g.pedido_id = pe.id and g.estado = 'aprobado')::float8 as aprobado,
              ((select sum(i.anticipo_monto) from public.pedido_items i where i.pedido_id = pe.id) + pe.envio_costo)::float8 as debido,
              (select count(*)::int from public.pagos g where g.pedido_id = pe.id and g.estado = 'pendiente') as abiertos
         from public.pedidos pe where pe.id = any ($1::uuid[]) order by pe.numero`,
      [ids],
    );
    for (const c of cobros) {
      expect(c.aprobado, `${c.numero}: solo se cobró el anticipo y el envío`).toBe(c.debido);
      expect(c.abiertos, `${c.numero}: no hay cobros abiertos`).toBe(0);
    }
    for (const f of antes as { estado: string }[]) expect(f.estado).toBe("preventa_anticipo");

    // «Mis preventas y saldo»: las seis, cada una con su anticipo, su saldo y el día que la apartó.
    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await contexto.newPage();
      await entrarPorPantalla(clienta, u.email, u.password);
      await clienta.goto("/cuenta/preventas");
      await expect(clienta.getByText("Saldo a favor disponible").locator("..")).toContainText(mxn(0));
      const tarjetas = clienta.getByRole("article");
      await expect(tarjetas).toHaveCount(6);
      for (const { p, precio } of casos) {
        const [{ creado }] = await consultaPg<{ creado: string }>(
          "select creado_en::text as creado from public.pedidos where id = $1",
          [p.id],
        );
        const tarjeta = tarjetas.filter({ hasText: `Pedido #${p.numero}` });
        await expect(tarjeta).toContainText("Apartado");
        await expect(tarjeta).toContainText(`Anticipo${mxn(precio / 2)}`);
        await expect(tarjeta).toContainText(`Saldo${mxn(precio / 2)}`);
        await expect(tarjeta).toContainText(`Apartado el${fechaCorta(new Date(creado).toISOString())}`);
      }
    } finally {
      await contexto.close();
    }

    // El panel: en la fila de cada preventa, en fila con su anticipo y su saldo.
    for (const { pv, p, precio } of casos) {
      await page.goto(`/panel/preventas/${pv.productoId}`);
      const fila = page.getByRole("table", { name: "Fila de pedidos" }).getByRole("row").nth(1);
      await expect(fila).toContainText(p.numero);
      await expect(fila).toContainText(mxn(precio / 2));
      await expect(fila).toContainText("En fila");
      await expect(page.getByText("Apartadas 1 · Pagadas al 100 % 0 · Por liquidar 0 · En gracia 0 · Llegadas 0 · Canceladas 0")).toBeVisible();
    }
  });
});

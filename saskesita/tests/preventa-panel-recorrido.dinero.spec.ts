/**
 * B7-bis T5 · Preventas (área 4) por el panel, de la pantalla a la base (inv:preventas):
 * - PV-02/3: el cupo y el cierre que se cambian en el editor valen en la siguiente compra
 *   (crear_pedido), también con el cupo por debajo de lo ya apartado (lo apartado se respeta).
 * - PV-05/5: un mixto: llega la preventa («Registrar llegada»), se aprueba el saldo y todo sale
 *   junto con una sola guía.
 * - PV-09/11: el comprobante del saldo que la clienta mandó por WhatsApp después de la pena
 *   se adjunta desde el detalle del pedido con la fecha de su estado de cuenta (T&C 6.9: «si tu
 *   pago entró a tiempo, no aplicamos la pena»); si entró después, queda como pago tardío. En un
 *   mixto (el pedido sigue vivo) la fecha es obligatoria y una posterior a su gracia no se adjunta;
 *   si Logística ya mandó lo de existencia con su propia guía, la pena ya no se quita y no se ofrece.
 * - PV-11/6 y PV-11/7: el proveedor cancela; la clienta elige el reembolso con su CLABE y su
 *   código, y la dueña lo marca transferido.
 * - PV-14/2 y PV-14/3: la tarjeta de «Preventas» con cada conteo mayor que 0 y el aviso de las
 *   piezas por repartir.
 * - PV-14/6: la auxiliar ve la fila y registra la llegada, sin las acciones de la administradora;
 *   el almacén no entra.
 *
 * Proyecto `dinero` con la sesión de la administradora (auth.setup): los clics son de ella; lo
 * demás se prepara por la BD con `jefa` (crearAdmin). Cada prueba usa su propio producto.
 */
import "./helpers/setup-ws";
import type { BrowserContext, Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import {
  apartar,
  crearPreventaProducto,
  intentarApartar,
  renglonDe,
  sumarStock,
  verificar,
  type PreventaProducto,
} from "./helpers/fila";
import {
  aprobarEnTarjeta,
  ESTADO_SESION,
  HAY_SESION_ADMIN,
  PNG_1X1,
  rechazarEnTarjeta,
  tarjetaDe,
} from "./helpers/panel-cobro";
import {
  borrarSubidasDePrueba,
  conComprobante,
  consultaPg,
  rpcComoPersonal,
  rpcServidor,
} from "./helpers/pedido-confiable";
import { comprobantesDe, pedidoDe, pagoDe, pedir, rondaDe, type PedidoCreado } from "./helpers/pedido-y-pago";
import {
  confirmado,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  terminosConL2,
  vencerSaldo,
  vencerUno,
} from "./helpers/preventas-bd";
import { esperarRecarga } from "./helpers/recarga-panel";
import { CLABE_PRUEBA } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";
import { mxn, pulsarHasta } from "./helpers/simulacion";
import { fechaDia } from "../src/lib/plazos/formato";

test.use({ storageState: ESTADO_SESION });

/** Una RPC de preparación que debe salir bien. */
function ok<T = unknown>(r: { data: unknown; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data as T;
}

/** Pulsa el botón hasta que aparezca el campo (el clic puede caer antes de hidratar). */
async function abrir(zona: Locator, boton: string, campo: string): Promise<void> {
  await expect(async () => {
    if (!(await zona.getByLabel(campo).isVisible())) {
      await zona.getByRole("button", { name: boton }).click({ timeout: 2_000 });
    }
    await expect(zona.getByLabel(campo)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

async function irA(page: Page, ruta: string): Promise<void> {
  await expect(async () => {
    await page.goto(ruta);
  }).toPass({ timeout: 15_000 });
}

const PRECIO = 1000; // crearPreventaProducto: anticipo del 50 %

const nombreDe = async (productoId: string) =>
  (await consultaPg<{ nombre: string }>("select nombre from public.productos where id = $1", [productoId]))[0].nombre;

/** El saldo pendiente más reciente del pedido. */
async function saldoDe(pedidoId: string): Promise<string> {
  const [g] = await consultaPg<{ id: string }>(
    "select id from public.pagos where pedido_id = $1 and concepto = 'saldo' order by creado_en desc limit 1",
    [pedidoId],
  );
  return g.id;
}

/** El código del correo: cuando la pantalla ya lo pidió (su fila existe), se pide otro por la RPC y ese es el vigente. */
async function codigoFresco(pedidoId: string, proposito: string, pedirOtro: () => Promise<{ codigo: string }>) {
  await expect
    .poll(
      async () =>
        (
          await consultaPg<{ n: number }>(
            "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = $2",
            [pedidoId, proposito],
          )
        )[0].n,
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);
  return (await pedirOtro()).codigo;
}

/** «Mi pedido» por el enlace privado, en un contexto sin sesión y con su IP. */
async function abrirMiPedido(contexto: BrowserContext, p: PedidoCreado): Promise<Page> {
  const page = await contexto.newPage();
  await page.goto(`/p/${p.respuesta.token as string}`);
  await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
  return page;
}

/** «Registrar llegada» de `piezas` en el detalle de la preventa: vista previa, «Confirmar llegada» y el diálogo. */
async function registrarLlegada(page: Page, piezas: number, esperado: string[]): Promise<void> {
  const previa = page.getByRole("region", { name: "Vista previa del reparto" });
  // Se repite entero: escrito antes de hidratar, React borraría el número y «Ver reparto» seguiría apagado.
  await expect(async () => {
    await page.getByLabel("Piezas que llegaron").fill(String(piezas));
    await page.getByRole("button", { name: "Ver reparto" }).click({ timeout: 2_000 });
    await expect(previa).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await expect(previa.getByRole("listitem")).toHaveText(esperado);
  await previa.getByRole("button", { name: "Confirmar llegada" }).click();
  await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
}

interface Caso {
  pv: PreventaProducto;
  p: PedidoCreado;
  saldo: string;
  /**
   * B7-quater T2: hoy en la tienda según la BASE al sembrar el caso (el mismo now() con que se venció
   * el saldo). Las fechas de la prueba salen de aquí y no del reloj al revisar: si la corrida cruza la
   * medianoche del Centro, la gracia sigue siendo la que se sembró.
   */
  hoy: string;
}

/** `n` días desde el día en que se sembró el caso (fecha AAAA-MM-DD de la tienda). */
const dia = (x: Caso, n: number) =>
  new Date(Date.parse(`${x.hoy}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test.describe("E2E · B7-bis T5: preventas por el panel (inv:preventas)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  let l2: string;
  const subidos: string[] = [];

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    jefa = await crearAdmin();
    l2 = await terminosConL2(true);
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await borrarSubidasDePrueba(subidos);
    await limpiarTodo();
  });

  /**
   * La pena real (como preventa-plazo-nuevo): anticipo verificado, pieza llegada, plazo del saldo
   * vencido hace 5 días (ya pasó la gracia de 3), regla «retener» aceptada con términos L2 y sus
   * avisos entregados; el vencimiento corre en una transacción que se confirma.
   */
  async function conPena(mixto = false, pagada = false): Promise<Caso> {
    const pv = await crearPreventaProducto({ stock: 1 });
    // El mixto lleva además una pieza de existencia: al vencer, el pedido sigue (pagado) con ella.
    const ex = mixto ? await crearVariante({ precio: 300, stock: 2 }) : null;
    // Revisión de B7-ter T1: con `pagada`, otra preventa del mismo mixto pagada al 100 % (sin saldo), que
    // sigue viva después del vencimiento.
    const cien = mixto && pagada ? await crearVariante({ precio: 600, stock: 1, esPreventa: true, anticipoPct: 100 }) : null;
    const p = ex
      ? await pedir([
          { variante_id: ex.varianteId, cantidad: 1 },
          { variante_id: pv.varianteId, cantidad: 1 },
          ...(cien ? [{ variante_id: cien.varianteId, cantidad: 1 }] : []),
        ])
      : await apartar(pv.varianteId);
    await verificar(jefa, p);
    ok(await rpcComoPersonal(jefa, "registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }), "registrar_llegada");
    const saldo = await saldoDe(p.id);
    ok(await rpcComoPersonal(jefa, "iniciar_plazo_liquidacion", { p_pago_id: saldo }), "iniciar_plazo_liquidacion");
    // El pedido se hizo hace un mes: la fecha de la transferencia cabe entre su creación y hoy.
    await consultaPg("update public.pedidos set creado_en = creado_en - interval '30 days' where id = $1", [p.id]);
    const { r, hoy } = await confirmado(async (c) => {
      // El día de la tienda en la base, en la misma transacción (el mismo now()) que vence el saldo.
      const [{ hoy }] = (
        await c.query<{ hoy: string }>("select ((now() at time zone 'America/Mexico_City')::date)::text as hoy")
      ).rows;
      await vencerSaldo(saldo, 5, c);
      await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
      await entregarAvisosSaldo(p.id, saldo, undefined, c);
      return { r: await vencerUno(p.id, saldo, c), hoy };
    });
    expect(r, "se aplicó la pena").toBe("vencido");
    return { pv, p, saldo, hoy };
  }

  // conPena vence el saldo al fin del día de hace 5 días: su gracia de 3 acabó al fin de antier.
  const finDeGracia = (x: Caso) => fechaDia(dia(x, -2));
  const PREGUNTA = "¿Te mandó por WhatsApp el comprobante de su saldo?";
  const textoCancelada = (x: Caso) =>
    `${PREGUNTA} Adjúntalo con la fecha de tu estado de cuenta: si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), se quita la pena y su preventa sigue; si no, pasa a «Pagos tardíos».`;

  /** Cambios de estado del pedido en la bitácora (trg_audit_pedidos), del más viejo al más nuevo. */
  const cambiosDeEstado = async (pedidoId: string) =>
    (
      await consultaPg<{ paso: string }>(
        `select (datos_antes ->> 'estado') || '>' || (datos_despues ->> 'estado') as paso
           from public.auditoria_pedidos
          where registro_id = $1 and accion = 'UPDATE'
            and datos_antes ->> 'estado' is distinct from datos_despues ->> 'estado'
          order by id`,
        [pedidoId],
      )
    ).map((f) => f.paso);

  /** «Adjuntar comprobante de WhatsApp» en «Pagos» del detalle, con la fecha del estado de cuenta. */
  async function adjuntarEnDetalle(page: Page, x: Caso, fecha: string, texto = textoCancelada(x)): Promise<void> {
    await irA(page, `/panel/pedidos/${x.p.id}`);
    const pagos = page.getByRole("region", { name: "Pagos" });
    await expect(pagos.getByText(texto)).toBeVisible();
    await abrir(pagos, "Adjuntar comprobante de WhatsApp", "Archivo del comprobante");
    await pagos
      .getByLabel("Archivo del comprobante")
      .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
    await pagos.getByLabel("Fecha de la transferencia (de tu estado de cuenta)").fill(fecha);
    await pagos.getByRole("button", { name: "Adjuntar" }).click();
    await expect.poll(async () => (await rondaDe(x.saldo)).length, { timeout: 20_000 }).toBe(1);
    const [c] = await comprobantesDe(x.saldo);
    expect(c).toMatchObject({ origen: "panel", estado_revision: "en_revision" });
    subidos.push(String(c.archivo_url));
  }

  test("PV-09/11: el saldo que entró a tiempo, adjuntado desde el panel con su fecha, quita la pena", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const x = await conPena();
    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "preventa_vencida" });

    // Entró dos días después de su plazo: dentro de la gracia de 3.
    await adjuntarEnDetalle(page, x, dia(x, -3));

    // Sin la pena, el pedido vuelve a la preventa con su comprobante en revisión.
    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "por_validar", cancelado_en: null, cancelado_origen: null });
    expect(await pagoDe(x.saldo)).toMatchObject({
      estado: "pendiente",
      cerrado_en: null,
      cerrado_motivo: null,
      fecha_transferencia: dia(x, -3),
    });
    const [renglon] = await consultaPg<{ cancelado: boolean; apartadas: number }>(
      "select cancelado_en is not null as cancelado, piezas_apartadas as apartadas from public.pedido_items where pedido_id = $1",
      [x.p.id],
    );
    expect(renglon).toEqual({ cancelado: false, apartadas: 1 });

    // La revisión del comprobante lo deja pagado, como cualquier saldo a tiempo.
    await irA(page, `/panel/validacion-pagos?pedido=${x.p.id}`);
    await aprobarEnTarjeta(tarjetaDe(page, x.p.numero));
    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    expect((await pagoDe(x.saldo)).estado).toBe("aprobado");
  });

  test("PV-09/11: el saldo que entró después de la gracia queda como pago tardío (la pena sigue)", async ({ page }) => {
    test.setTimeout(120_000);
    const x = await conPena();

    // Entró ayer: su gracia acabó hace dos días.
    await adjuntarEnDetalle(page, x, dia(x, -1));

    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "preventa_vencida" });
    expect(await pagoDe(x.saldo)).toMatchObject({ estado: "pendiente", cerrado_en: null });
    const [renglon] = await consultaPg<{ causa: string | null }>(
      "select cancelacion_causa as causa from public.pedido_items where pedido_id = $1",
      [x.p.id],
    );
    expect(renglon.causa).toBe("no_liquidado");

    await irA(page, `/panel/validacion-pagos?pestana=tardios&pedido=${x.p.id}`);
    await expect(tarjetaDe(page, x.p.numero)).toBeVisible();
  });

  // B7-ter T2 ([17]): la auxiliar no lee compensaciones (RLS); el detalle no veía que la clienta ya eligió
  // lo que nació al vencer y, con su sesión, le prometía «se quita la pena y su preventa sigue» (la base
  // lo manda a «Pagos tardíos»). Ahora ese sí/no se lee con el cliente de servicio.
  test("PV-09/11 (B7-ter T2): con la sesión de la auxiliar, si la clienta ya eligió lo del vencimiento, no promete quitar la pena", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const x = await conPena();
    // La clienta ya eligió (reembolso) lo que nació al vencer.
    const elegidas = await consultaPg<{ id: string }>(
      `update public.compensaciones
          set estado = 'por_transferir', elegido_por = 'clienta_enlace', elegido_en = now()
        where pedido_id = $1 and estado = 'esperando_eleccion'
          and (causa = 'no_liquidado' or (causa = 'envio_no_prestado' and pago_id is null))
       returning id`,
      [x.p.id],
    );
    expect(elegidas.length, "al vencer nació algo que la clienta elige").toBeGreaterThan(0);
    const YA_ELIGIO = `${PREGUNTA} Adjúntalo: pasa a «Pagos tardíos». Esta pena ya no se puede quitar desde aquí: la clienta ya eligió cómo recibir lo que le devolvimos al cancelarse su preventa.`;

    // La administradora (control).
    await irA(page, `/panel/pedidos/${x.p.id}`);
    await expect(page.getByRole("region", { name: "Pagos" }).getByText(YA_ELIGIO)).toBeVisible();

    const aux = await crearAdmin("auxiliar");
    const ctxAux = await nuevoContexto(browser);
    try {
      const pg = await ctxAux.newPage();
      await entrarPorPantalla(pg, aux.email, aux.password);
      await irA(pg, `/panel/pedidos/${x.p.id}`);
      const pagos = pg.getByRole("region", { name: "Pagos" });
      await expect(pagos.getByText(YA_ELIGIO)).toBeVisible();
      await expect(pagos.getByText("se quita la pena y su preventa sigue", { exact: false })).toHaveCount(0);
      // Se puede adjuntar: entra como tardío.
      await expect(pagos.getByRole("button", { name: "Adjuntar comprobante de WhatsApp" })).toBeVisible();
    } finally {
      await ctxAux.close();
    }
  });

  test("PV-09/11: un mixto con la pena: sin fecha no se adjunta; a tiempo, quita la pena y la preventa sigue", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const x = await conPena(true);
    expect((await pedidoDe(x.p.id)).estado, "el mixto sigue con lo de existencia").toBe("pagado");

    await irA(page, `/panel/pedidos/${x.p.id}`);
    const pagos = page.getByRole("region", { name: "Pagos" });
    await expect(
      pagos.getByText(
        `${PREGUNTA} Adjúntalo con la fecha de tu estado de cuenta: si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), se quita la pena y su preventa sigue. Si entró después, la pena se queda: en «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió.`,
      ),
    ).toBeVisible();
    await abrir(pagos, "Adjuntar comprobante de WhatsApp", "Archivo del comprobante");
    await pagos
      .getByLabel("Archivo del comprobante")
      .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
    const fecha = pagos.getByLabel("Fecha de la transferencia (de tu estado de cuenta)");
    const adjuntar = pagos.getByRole("button", { name: "Adjuntar" });

    // Sin fecha no se sabe si entró a tiempo: no sube nada. (B7-ter T1, D-d: tarde ya entra, como tardío.)
    await adjuntar.click();
    await expect(pagos.getByRole("alert")).toHaveText("Escribe la fecha de la transferencia: con ella se sabe si entró a tiempo.");
    expect(await comprobantesDe(x.saldo)).toEqual([]);
    expect(await pagoDe(x.saldo)).toMatchObject({ estado: "pendiente", cerrado_motivo: "mixto_vencido" });

    // Antier, el último día de su gracia: se quita la pena, la preventa vuelve y su comprobante queda en revisión.
    await fecha.fill(dia(x, -2));
    await adjuntar.click();
    await expect.poll(async () => (await rondaDe(x.saldo)).length, { timeout: 20_000 }).toBe(1);
    const [c] = await comprobantesDe(x.saldo);
    expect(c).toMatchObject({ origen: "panel", estado_revision: "en_revision" });
    subidos.push(String(c.archivo_url));
    const [{ n }] = await consultaPg<{ n: number }>(
      "select count(*)::int n from storage.objects where bucket_id = 'comprobantes' and name like $1",
      [`pedidos/${x.p.id}/%`],
    );
    expect(n, "solo se subió el que se registró").toBe(1);
    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "por_validar", guia_tracking: null });
    expect((await cambiosDeEstado(x.p.id)).slice(-2)).toEqual(["pagado>preventa_anticipo", "preventa_anticipo>por_validar"]);
    expect(await pagoDe(x.saldo)).toMatchObject({
      estado: "pendiente",
      cerrado_en: null,
      cerrado_motivo: null,
      fecha_transferencia: dia(x, -2),
    });
    const renglones = await consultaPg<{ preventa: boolean; cancelado: boolean; apartadas: number }>(
      `select es_preventa as preventa, cancelado_en is not null as cancelado, piezas_apartadas as apartadas
         from public.pedido_items where pedido_id = $1 order by es_preventa`,
      [x.p.id],
    );
    // Lo de existencia sigue igual; la preventa vuelve con su pieza apartada.
    expect(renglones).toMatchObject([
      { preventa: false, cancelado: false },
      { preventa: true, cancelado: false, apartadas: 1 },
    ]);
  });

  // B7-ter T1 (D-d; T&C 6.9 y el correo preventa_vencida: «Si ya habías transferido tu saldo antes del …
  // escríbenos con él y lo revisamos»): antes no se ofrecía adjuntar y la pena se quedaba aunque el saldo
  // hubiera entrado a tiempo. Ahora el comprobante entra, la preventa no vuelve (el envío ya se usó) y
  // «Registrar el pago y compensar» le devuelve todo lo adelantado por la preventa, sin cancelar el pedido.
  test("PV-09/11: un mixto que Logística ya mandó con su propia guía: el saldo a tiempo se registra y se devuelve todo, sin pena", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const x = await conPena(true);
    // «Marcar como enviado» del panel (acciones-envios): lo de existencia sale con su guía.
    const u = await jefa.sb
      .from("pedidos")
      .update({ paqueteria: "estafeta", guia_tracking: `${MARCA}-EXIST`, estado: "enviado" })
      .eq("id", x.p.id);
    expect(u.error, u.error?.message).toBeNull();

    await adjuntarEnDetalle(
      page,
      x,
      dia(x, -2),
      `${PREGUNTA} Adjúntalo con la fecha de tu estado de cuenta. Su preventa ya no puede volver: lo de existencia ya salió con su propia guía. En «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió y, si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), también todo lo que adelantó por la preventa: no hay pena. El pedido no se cancela.`,
    );
    expect(await pagoDe(x.saldo)).toMatchObject({ estado: "pendiente", cerrado_en: null, fecha_transferencia: dia(x, -2) });
    expect((await pedidoDe(x.p.id)).estado, "el pedido no se mueve").toBe("enviado");

    // En «Comprobantes»: sin «✓ Aprobar» (no hay preventa que surtir); «Registrar el pago y compensar» no cancela.
    await irA(page, `/panel/validacion-pagos?pedido=${x.p.id}`);
    const tarjeta = tarjetaDe(page, x.p.numero);
    await expect(tarjeta).toContainText("Es el saldo de una preventa que ya se canceló por no liquidarse: no hay nada que surtir.");
    await expect(tarjeta.getByRole("button", { name: "✓ Aprobar" })).toHaveCount(0);
    await abrir(tarjeta, "Registrar el pago y compensar", "Fecha de la transferencia (de tu estado de cuenta)");
    await tarjeta.getByLabel("Fecha de la transferencia (de tu estado de cuenta)").fill(dia(x, -2));
    await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("el pedido sigue con lo de existencia: no se cancela");
    await dialogo.locator("[data-confirmar]").click();
    await expect.poll(async () => (await pagoDe(x.saldo)).estado, { timeout: 20_000 }).toBe("aprobado");

    const comps = await consultaPg<{ causa: string; estado: string; monto: number }>(
      `select causa::text as causa, estado::text as estado, (monto_de_pago + monto_de_saldo)::float8 as monto
         from public.compensaciones where pedido_id = $1 and estado not in ('cancelada', 'sin_efecto') order by creado_en`,
      [x.p.id],
    );
    const [{ precio }] = await consultaPg<{ precio: number }>(
      "select (precio_unitario * cantidad)::float8 as precio from public.pedido_items where pedido_id = $1 and es_preventa",
      [x.p.id],
    );
    // Todo lo adelantado por la preventa: el anticipo que retuvo la pena más el saldo que transfirió.
    expect(comps.filter((c) => c.causa === "no_liquidado")).toEqual([{ causa: "no_liquidado", estado: "esperando_eleccion", monto: precio }]);
    expect((await pedidoDe(x.p.id)).estado).toBe("enviado");
    const [aviso] = await consultaPg<{ sin_pena: boolean }>(
      "select (datos ->> 'sin_pena')::boolean as sin_pena from public.avisos where pedido_id = $1 and tipo = 'compensacion_ofrecida'",
      [x.p.id],
    );
    expect(aviso, "el correo dice «No aplicamos la pena…»").toEqual({ sin_pena: true });

    // «Mi pedido» lo dice igual.
    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await abrirMiPedido(contexto, x.p);
      await expect(clienta.getByRole("main")).toContainText(
        "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.",
      );
    } finally {
      await contexto.close();
    }
  });

  // Revisión de B7-ter T1 (T&C 6.9): la preventa «se cayó» se mide por el saldo. Con otra preventa del
  // mismo mixto pagada al 100 % (viva, sin saldo), «Comprobantes» antes la trataba como un saldo normal
  // (ofrecía «✓ Aprobar», que la BD rechaza) y la BD no compensaba. Ahora sigue el camino del saldo caído.
  const CAIDA = "Es el saldo de una preventa que ya se canceló por no liquidarse: no hay nada que surtir.";
  /** «Registrar el pago y compensar» en «Comprobantes», con la fecha de la transferencia. */
  async function registrarYCompensar(page: Page, x: Caso, fecha: string): Promise<void> {
    await irA(page, `/panel/validacion-pagos?pedido=${x.p.id}`);
    const tarjeta = tarjetaDe(page, x.p.numero);
    await expect(tarjeta).toContainText(CAIDA);
    await expect(tarjeta.getByRole("button", { name: "✓ Aprobar" })).toHaveCount(0);
    await abrir(tarjeta, "Registrar el pago y compensar", "Fecha de la transferencia (de tu estado de cuenta)");
    await tarjeta.getByLabel("Fecha de la transferencia (de tu estado de cuenta)").fill(fecha);
    await tarjeta.getByRole("button", { name: "Confirmar aprobación" }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("el pedido sigue con lo de existencia: no se cancela");
    await dialogo.locator("[data-confirmar]").click();
    await expect.poll(async () => (await pagoDe(x.saldo)).estado, { timeout: 20_000 }).toBe("aprobado");
  }
  const vivasDe = async (pedidoId: string) =>
    consultaPg<{ causa: string; monto: number }>(
      `select causa::text as causa, (monto_de_pago + monto_de_saldo)::float8 as monto
         from public.compensaciones where pedido_id = $1 and estado not in ('cancelada', 'sin_efecto') order by creado_en`,
      [pedidoId],
    );
  const preventasDe = async (pedidoId: string) =>
    consultaPg<{ precio: number; causa: string | null; viva: boolean }>(
      `select precio_unitario::float8 as precio, cancelacion_causa as causa, cancelado_en is null as viva
         from public.pedido_items where pedido_id = $1 and es_preventa order by precio_unitario`,
      [pedidoId],
    );

  // Revisión 2 de B7-ter T1 (D-d; T&C 6.9): rechazada la ronda del saldo caído de un mixto vivo,
  // rechazar_revision lo deja pendiente y abierto, sin ronda y fuera de «Esperando pago», y el correo le pide
  // su comprobante por WhatsApp («te devolvemos tu dinero»). Antes el detalle no ofrecía cómo registrarlo y
  // «Ver en Comprobantes →» llevaba a «Esperando pago», donde no sale.
  test("PV-09/11 (revisión 2): rechazada la ronda del saldo caído, se adjunta otra vez desde el detalle y se compensa, sin pena", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const x = await conPena(true);
    const u = await jefa.sb
      .from("pedidos")
      .update({ paqueteria: "estafeta", guia_tracking: `${MARCA}-EXIST3`, estado: "enviado" })
      .eq("id", x.p.id);
    expect(u.error, u.error?.message).toBeNull();
    await adjuntarEnDetalle(
      page,
      x,
      dia(x, -2),
      `${PREGUNTA} Adjúntalo con la fecha de tu estado de cuenta. Su preventa ya no puede volver: lo de existencia ya salió con su propia guía. En «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió y, si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), también todo lo que adelantó por la preventa: no hay pena. El pedido no se cancela.`,
    );

    // «✕ Rechazar» en «Comprobantes».
    await irA(page, `/panel/validacion-pagos?pedido=${x.p.id}`);
    await rechazarEnTarjeta(tarjetaDe(page, x.p.numero), "No se ve la referencia del banco");
    await expect
      .poll(async () => (await comprobantesDe(x.saldo)).map((c) => c.estado_revision), { timeout: 20_000 })
      .toEqual(["rechazado"]);
    expect(await pagoDe(x.saldo)).toMatchObject({ estado: "pendiente", cerrado_en: null, cerrado_motivo: null });
    expect((await pedidoDe(x.p.id)).estado).toBe("enviado");

    // El detalle lo ofrece otra vez, sin mandar a «Esperando pago».
    await irA(page, `/panel/pedidos/${x.p.id}`);
    const pagos = page.getByRole("region", { name: "Pagos" });
    await expect(
      pagos.getByText(
        `¿Te mandó otro comprobante de su saldo? Adjúntalo con la fecha de tu estado de cuenta. En «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió y, si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), también todo lo que adelantó por la preventa: no hay pena. El pedido no se cancela.`,
      ),
    ).toBeVisible();
    await expect(pagos.getByRole("link", { name: "Ver en Comprobantes →" })).toHaveCount(0);
    await abrir(pagos, "Adjuntar comprobante de WhatsApp", "Archivo del comprobante");
    await pagos
      .getByLabel("Archivo del comprobante")
      .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
    await pagos.getByLabel("Fecha de la transferencia (de tu estado de cuenta)").fill(dia(x, -2));
    await pagos.getByRole("button", { name: "Adjuntar" }).click();
    await expect.poll(async () => (await rondaDe(x.saldo)).length, { timeout: 20_000 }).toBe(1);
    const otro = (await comprobantesDe(x.saldo)).find((c) => c.estado_revision === "en_revision")!;
    expect(otro).toMatchObject({ origen: "panel", ronda: 2 });
    subidos.push(String(otro.archivo_url));

    // Ya con su ronda, el detalle manda a «Por revisar» y ahí se registra y se compensa.
    await expect(async () => {
      await irA(page, `/panel/pedidos/${x.p.id}`);
      await expect(pagos.getByRole("link", { name: "Ver en Comprobantes →" })).toHaveAttribute(
        "href",
        `/panel/validacion-pagos?pedido=${x.p.id}`,
        { timeout: 3_000 },
      );
    }).toPass({ timeout: 30_000 });
    await registrarYCompensar(page, x, dia(x, -2));

    // A tiempo: todo lo adelantado por la preventa (anticipo retenido + saldo), sin pena y sin cancelar.
    const [{ precio }] = await consultaPg<{ precio: number }>(
      "select (precio_unitario * cantidad)::float8 as precio from public.pedido_items where pedido_id = $1 and es_preventa",
      [x.p.id],
    );
    expect((await vivasDe(x.p.id)).filter((c) => c.causa === "no_liquidado")).toEqual([{ causa: "no_liquidado", monto: precio }]);
    expect((await pedidoDe(x.p.id)).estado).toBe("enviado");
  });

  test("PV-09/11 (revisión): un mixto con otra preventa pagada al 100 % que ya salió: el saldo a tiempo se compensa todo, sin pena", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const x = await conPena(true, true);
    expect(await preventasDe(x.p.id), "la pagada al 100 % sigue viva; la otra cayó").toEqual([
      { precio: 600, causa: null, viva: true },
      { precio: 1000, causa: "no_liquidado", viva: false },
    ]);
    const u = await jefa.sb
      .from("pedidos")
      .update({ paqueteria: "estafeta", guia_tracking: `${MARCA}-EXIST2`, estado: "enviado" })
      .eq("id", x.p.id);
    expect(u.error, u.error?.message).toBeNull();

    await adjuntarEnDetalle(
      page,
      x,
      dia(x, -2),
      `${PREGUNTA} Adjúntalo con la fecha de tu estado de cuenta. Su preventa ya no puede volver: lo de existencia ya salió con su propia guía. En «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió y, si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), también todo lo que adelantó por la preventa: no hay pena. El pedido no se cancela.`,
    );
    await registrarYCompensar(page, x, dia(x, -2));

    // Todo lo adelantado por la que cayó (anticipo retenido más el saldo transferido), sin pena.
    expect((await vivasDe(x.p.id)).filter((c) => c.causa === "no_liquidado")).toEqual([{ causa: "no_liquidado", monto: 1000 }]);
    expect((await pedidoDe(x.p.id)).estado).toBe("enviado");
    expect((await preventasDe(x.p.id))[0], "la pagada al 100 % no se toca").toEqual({ precio: 600, causa: null, viva: true });
  });

  test("PV-09/11 (revisión): un mixto pagado con otra preventa pagada al 100 %: el saldo tarde se compensa como pago tardío", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const x = await conPena(true, true);
    expect((await pedidoDe(x.p.id)).estado, "el mixto sigue con lo de existencia").toBe("pagado");
    const [{ monto }] = await consultaPg<{ monto: number }>("select monto::float8 as monto from public.pagos where id = $1", [
      x.saldo,
    ]);

    // Entró ayer: su gracia acabó antier. La pena se queda y el comprobante entra como tardío.
    await adjuntarEnDetalle(
      page,
      x,
      dia(x, -1),
      `${PREGUNTA} Adjúntalo con la fecha de tu estado de cuenta: si la transferencia entró a más tardar el ${finDeGracia(x)} (fin de su gracia), se quita la pena y su preventa sigue. Si entró después, la pena se queda: en «Comprobantes», «Registrar el pago y compensar» le devuelve lo que transfirió.`,
    );
    expect((await pedidoDe(x.p.id)).estado, "el pedido no se mueve").toBe("pagado");
    await registrarYCompensar(page, x, dia(x, -1));

    // Solo lo transferido: la pena sigue.
    const vivas = await vivasDe(x.p.id);
    expect(vivas.filter((c) => c.causa === "pago_tardio")).toEqual([{ causa: "pago_tardio", monto }]);
    expect(vivas.filter((c) => c.causa === "no_liquidado")).toEqual([]);
    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    expect((await preventasDe(x.p.id))[0]).toEqual({ precio: 600, causa: null, viva: true });
  });

  test("PV-02/3: el cupo y el cierre que se cambian en el editor valen en la siguiente compra", async ({ page }) => {
    test.setTimeout(150_000);
    const pv = await crearPreventaProducto({ precio: PRECIO, cupo: 2 });
    const nombre = await nombreDe(pv.productoId);
    const apartados = [await apartar(pv.varianteId), await apartar(pv.varianteId)];
    expect((await intentarApartar(pv.varianteId)).error?.message).toMatch(/PREVENTA_SIN_CUPO/);

    /** Cambia los campos en el editor y guarda, como la dueña. */
    async function guardar(campos: { cupo?: string; cierre?: string }): Promise<void> {
      await irA(page, `/panel/productos/${pv.productoId}/editar`);
      if (campos.cupo !== undefined) await page.getByLabel("Cupo (piezas)").fill(campos.cupo);
      if (campos.cierre !== undefined) await page.getByLabel("Cierre de la preventa (hora del Centro)").fill(campos.cierre);
      await page.getByRole("button", { name: "Guardar cambios" }).click();
      await page.waitForURL("**/panel/productos");
    }
    const producto = async () =>
      (
        await consultaPg<{ cupo: number | null; cerrada: boolean | null }>(
          "select preventa_cupo as cupo, preventa_cierre_en <= now() as cerrada from public.productos where id = $1",
          [pv.productoId],
        )
      )[0];

    // Sube el cupo a 3: la siguiente compra ya entra.
    await guardar({ cupo: "3" });
    expect(await producto()).toEqual({ cupo: 3, cerrada: null });
    apartados.push(await apartar(pv.varianteId));

    // Lo baja a 1, por debajo de las 3 apartadas: lo apartado se queda y nadie más entra.
    await guardar({ cupo: "1" });
    expect((await producto()).cupo).toBe(1);
    expect((await intentarApartar(pv.varianteId)).error?.message).toMatch(/PREVENTA_SIN_CUPO/);
    const vivos = await consultaPg<{ estado: string; cancelado: boolean }>(
      `select pe.estado::text as estado, i.cancelado_en is not null as cancelado
         from public.pedidos pe join public.pedido_items i on i.pedido_id = pe.id
        where pe.id = any ($1::uuid[])`,
      [apartados.map((x) => x.id)],
    );
    expect(vivos).toEqual(apartados.map(() => ({ estado: "pendiente_pago", cancelado: false })));
    await irA(page, "/panel/preventas");
    const tarjeta = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: nombre, exact: true }) });
    await expect(tarjeta).toContainText("Cupo lleno");
    await expect(tarjeta.getByRole("progressbar", { name: "Cupo: 3 de 1 lugares apartados" })).toBeVisible();

    // Sin cupo y con el cierre en el pasado: ya cerró. Con el cierre en el futuro: vuelve a entrar.
    await guardar({ cupo: "", cierre: `${fechaCentro(-1)}T10:00` });
    expect(await producto()).toEqual({ cupo: null, cerrada: true });
    expect((await intentarApartar(pv.varianteId)).error?.message).toMatch(/PREVENTA_CERRADA/);
    await guardar({ cierre: `${fechaCentro(5)}T18:00` });
    expect(await producto()).toEqual({ cupo: null, cerrada: false });
    await apartar(pv.varianteId);
  });

  test("PV-05/5: un mixto: llega la preventa, se aprueba el saldo y todo sale junto con una sola guía", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const pv = await crearPreventaProducto({ precio: PRECIO });
    const ex = await crearVariante({ precio: 300, stock: 2 });
    const p = await pedir([
      { variante_id: ex.varianteId, cantidad: 1 },
      { variante_id: pv.varianteId, cantidad: 1 },
    ]);
    await verificar(jefa, p);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");

    await irA(page, `/panel/preventas/${pv.productoId}`);
    await registrarLlegada(page, 1, [`Pedido ${p.numero}: 1 pieza(s), completa · le avisamos «¡Llegó!»`]);
    await expect.poll(async () => (await renglonDe(p.id, pv.varianteId)).llegada, { timeout: 15_000 }).toBe(true);

    // El saldo (la otra mitad de la preventa) se revisa como cualquier comprobante.
    const saldo = await saldoDe(p.id);
    expect(await pagoDe(saldo)).toMatchObject({ estado: "pendiente", monto: 500 });
    await conComprobante(saldo);
    await irA(page, `/panel/validacion-pagos?pedido=${p.id}`);
    await aprobarEnTarjeta(tarjetaDe(page, p.numero));
    expect((await pedidoDe(p.id)).estado).toBe("pagado");

    const guia = `${MARCA}-MIXTO`;
    await irA(page, `/panel/pedidos/${p.id}`);
    const acciones = page.locator("section").filter({ has: page.getByRole("heading", { name: "Acciones", exact: true }) });
    const estado = async () => String((await pedidoDe(p.id)).estado);
    // La base cambia antes de que llegue la recarga dura con que termina la acción (bug de Next #86055): sin
    // esperarla, la guía de abajo podía caer en la página vieja («pagado»), que al responder la acción vuelve
    // a habilitar sus botones.
    await esperarRecarga(page, () =>
      pulsarHasta(acciones.getByRole("button", { name: "→ En preparación" }), async () => (await estado()) === "en_preparacion"),
    );
    // Se repite entero en cada intento: escrito antes de hidratar, React borraría la guía.
    await expect(async () => {
      if ((await estado()) !== "enviado") {
        await acciones.getByRole("button", { name: /Estafeta/ }).click({ timeout: 2_000 });
        await acciones.getByPlaceholder(/Número de guía/).fill(guia, { timeout: 2_000 });
        await acciones.getByRole("button", { name: /Marcar como enviado/ }).click({ timeout: 2_000 });
      }
      expect(await estado()).toBe("enviado");
    }).toPass({ timeout: 30_000 });

    // Una sola guía para todo: lo de existencia no salió aparte.
    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "enviado",
      paqueteria: "estafeta",
      guia_tracking: guia,
      guia_existencia: null,
      existencia_enviada_en: null,
    });
    const renglones = await consultaPg<{ preventa: boolean; cancelado: boolean }>(
      "select es_preventa as preventa, cancelado_en is not null as cancelado from public.pedido_items where pedido_id = $1 order by es_preventa",
      [p.id],
    );
    expect(renglones).toEqual([
      { preventa: false, cancelado: false },
      { preventa: true, cancelado: false },
    ]);
    expect(await inventarioDe(ex.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    expect(await inventarioDe(pv.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });
  });

  test("PV-11/6 y PV-11/7: el proveedor cancela; la clienta elige reembolso con su CLABE y la dueña lo transfiere", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    const pv = await crearPreventaProducto({ precio: PRECIO });
    const p = await apartar(pv.varianteId);
    await verificar(jefa, p);
    ok(
      await rpcComoPersonal(jefa, "cancelar_preventa_producto", {
        p_producto_id: pv.productoId,
        p_nota: "El fabricante canceló la producción",
      }),
      "cancelar_preventa_producto",
    );
    const leer = async () =>
      (
        await consultaPg<{
          id: string;
          monto: number;
          opciones: string[];
          estado: string;
          transferir: number | null;
          referencia: string | null;
        }>(
          `select id, (monto_de_pago + monto_de_saldo)::float8 as monto, opciones::text[] as opciones,
                  estado::text as estado, monto_transferir::float8 as transferir, referencia
             from public.compensaciones where pedido_id = $1 and causa = 'proveedor'`,
          [p.id],
        )
      )[0];
    const comp = await leer();
    // Todo lo que pagó: el anticipo (500) y el envío (200).
    expect(comp).toMatchObject({ monto: 700, opciones: ["reembolso", "credito"], estado: "esperando_eleccion" });

    const contexto = await nuevoContexto(browser);
    try {
      const clienta = await abrirMiPedido(contexto, p);
      const principal = clienta.getByRole("main");
      await expect(
        principal.getByRole("heading", { name: `Tienes ${mxn(700)} a tu favor por la cancelación del proveedor` }),
      ).toBeVisible();
      await principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" }).check();
      await principal.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
      await principal.getByLabel("Titular de la cuenta").fill("Clienta de Prueba");
      await principal.getByLabel("Banco", { exact: true }).fill("BBVA");
      const consiento = principal.getByLabel(/Doy mi consentimiento expreso/);
      if ((await consiento.count()) > 0) await consiento.check();
      await principal.getByRole("button", { name: "Continuar" }).click();
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
      const codigo = await codigoFresco(p.id, "confirmar_compensacion", () =>
        rpcServidor("solicitar_codigo_confirmacion", {
          p_numero: p.numero,
          p_token: p.respuesta.token,
          p_auth_uid: null,
          p_compensacion_id: comp.id,
          p_opcion: "reembolso",
          p_clabe: CLABE_PRUEBA,
        }),
      );
      await principal.getByLabel("Código de 6 dígitos").fill(codigo);
      await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
      await expect.poll(async () => (await leer()).estado, { timeout: 15_000 }).toBe("por_transferir");
      expect((await leer()).transferir).toBe(700);

      // La dueña lo transfiere desde «Reembolsos y créditos».
      const referencia = `${MARCA}-PROV`.slice(0, 30);
      await irA(page, `/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
      const porTransferir = page.getByRole("article", { name: `Pedido #${p.numero}` });
      await expect(porTransferir).toContainText("El proveedor canceló");
      await expect(porTransferir).toContainText("terminada en 7899");
      await porTransferir.getByLabel("Clave de rastreo o referencia").fill(referencia);
      await porTransferir.getByRole("button", { name: "Marcar transferido" }).click();
      await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
      await expect(porTransferir).toHaveCount(0, { timeout: 20_000 });
      expect(await leer()).toMatchObject({ estado: "transferido", transferir: 700, referencia });
      await irA(page, `/panel/reembolsos?pestana=historial&pedido=${p.id}`);
      await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText("Transferido");

      // Y la clienta lo ve en «Mi pedido».
      await clienta.reload();
      await expect(principal).toContainText(`Te devolvimos ${mxn(700)} el `);
    } finally {
      await contexto.close();
    }
  });

  test("PV-14/2 y PV-14/3: la tarjeta de «Preventas» cuenta cada paso y avisa las piezas por repartir", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const cierre = new Date(Date.now() + 10 * 86_400_000 + 5 * 3_600_000).toISOString();
    const pv = await crearPreventaProducto({ precio: PRECIO, cupo: 10, cierreEn: cierre });
    const nombre = await nombreDe(pv.productoId);
    // En orden de compra: las dos primeras reciben su pieza; luego una pagada completa, una que se
    // cancela por el proveedor y una que espera.
    const porLiquidar = await apartar(pv.varianteId);
    const enGracia = await apartar(pv.varianteId);
    const completa = await pedir([{ variante_id: pv.varianteId, cantidad: 1, anticipo: PRECIO } as { variante_id: string; cantidad: number }]);
    const cancelada = await apartar(pv.varianteId);
    const esperando = await apartar(pv.varianteId);
    for (const x of [porLiquidar, enGracia, completa, cancelada, esperando]) await verificar(jefa, x);
    expect(
      (await consultaPg<{ saldo: number }>("select saldo_monto::float8 as saldo from public.pedido_items where pedido_id = $1", [completa.id]))[0].saldo,
    ).toBe(0);

    await sumarStock(pv.varianteId, 2);
    for (const x of [porLiquidar, enGracia]) {
      ok(await rpcComoPersonal(jefa, "registrar_llegada", { p_pedido_id: x.id, p_item_ids: null }), "registrar_llegada");
      ok(await rpcComoPersonal(jefa, "iniciar_plazo_liquidacion", { p_pago_id: await saldoDe(x.id) }), "iniciar_plazo");
    }
    // Su plazo venció ayer: está en la gracia de 3 días.
    await vencerSaldo(await saldoDe(enGracia.id), 1);
    const [{ id: renglon }] = await consultaPg<{ id: string }>("select id from public.pedido_items where pedido_id = $1", [
      cancelada.id,
    ]);
    ok(
      await rpcComoPersonal(jefa, "cancelar_preventa_renglones", {
        p_pedido_id: cancelada.id,
        p_item_ids: [renglon],
        p_causa: "proveedor",
        p_motivo: "El proveedor no surtió esta pieza",
      }),
      "cancelar_preventa_renglones",
    );

    const tarjeta = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: nombre, exact: true }) });
    const CONTEOS = "Apartadas 4 · Pagadas al 100 % 1 · Por liquidar 1 · En gracia 1 · Llegadas 2 · Canceladas 1";
    const POR_REPARTIR = "1 pieza(s) por repartir: entra y pulsa «Repartir».";
    await irA(page, "/panel/preventas");
    await expect(tarjeta).toContainText("Llegando · Llega en ");
    await expect(tarjeta).toContainText(/Cierra el .+ \(hora del Centro\) · faltan 10 d \d+ h/);
    await expect(tarjeta.getByRole("progressbar", { name: "Cupo: 4 de 10 lugares apartados" })).toBeVisible();
    await expect(tarjeta).toContainText("4 de 10");
    await expect(tarjeta.getByText(CONTEOS)).toBeVisible();
    // Sin piezas sueltas todavía: no hay nada que repartir.
    await expect(tarjeta.getByText(/por repartir/)).toHaveCount(0);

    // Sobra una pieza y hay quien la espera: la tarjeta lo avisa.
    await sumarStock(pv.varianteId, 1);
    await irA(page, "/panel/preventas");
    await expect(tarjeta.getByText(POR_REPARTIR)).toBeVisible();
    await expect(tarjeta.getByText(CONTEOS)).toBeVisible();
  });

  test("PV-14/6: la auxiliar ve la fila y registra la llegada, sin las acciones de la administradora; el almacén no entra", async ({
    page,
    browser,
    baseURL,
  }) => {
    test.setTimeout(180_000);
    const origen = new URL(baseURL!).origin;
    const pv = await crearPreventaProducto({ precio: PRECIO });
    const p = await apartar(pv.varianteId);
    await verificar(jefa, p);
    const ruta = `/panel/preventas/${pv.productoId}`;
    const BOTONES_JEFA = ["Cerrar ahora", "Cancelar la preventa a todas", "Pasar a existencia", "Cambiar fecha y avisar"];

    // La administradora (control): ve la columna «Acción», «Saltar» y las acciones del producto.
    await irA(page, ruta);
    await expect(page.getByRole("table", { name: "Fila de pedidos" }).getByRole("columnheader", { name: "Acción" })).toHaveCount(1);
    await expect(page.getByText("Saltar", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Acciones del producto" })).toBeVisible();
    // «Pasar a existencia» solo sale con piezas sueltas o sin pedidos abiertos (aquí hay uno esperando).
    for (const b of BOTONES_JEFA.filter((x) => x !== "Pasar a existencia")) {
      await expect(page.getByRole("button", { name: b }), b).toHaveCount(1);
    }

    const aux = await crearAdmin("auxiliar");
    const ctxAux = await nuevoContexto(browser);
    try {
      const pg = await ctxAux.newPage();
      await entrarPorPantalla(pg, aux.email, aux.password);
      await irA(pg, ruta);
      const fila = pg.getByRole("table", { name: "Fila de pedidos" });
      await expect(fila.getByRole("row").nth(1)).toContainText(p.numero);
      await expect(fila.getByRole("row").nth(1)).toContainText(mxn(500));
      await expect(fila.getByRole("columnheader", { name: "Acción" })).toHaveCount(0);
      await expect(pg.getByText("Saltar", { exact: true })).toHaveCount(0);
      await expect(pg.getByRole("heading", { name: "Acciones del producto" })).toHaveCount(0);
      for (const b of BOTONES_JEFA) await expect(pg.getByRole("button", { name: b }), b).toHaveCount(0);

      await registrarLlegada(pg, 1, [`Pedido ${p.numero}: 1 pieza(s), completa · le avisamos «¡Llegó!»`]);
      await expect.poll(async () => (await renglonDe(p.id, pv.varianteId)).llegada, { timeout: 15_000 }).toBe(true);
      expect(await renglonDe(p.id, pv.varianteId)).toMatchObject({ piezas_apartadas: 1 });
      expect(await inventarioDe(pv.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
      const [bitacora] = await consultaPg<{ quien: string | null }>(
        `select ua.auth_user_id::text as quien
           from public.movimientos_inventario m
           left join public.usuarios_admin ua on ua.id = m.usuario_admin_id
          where m.variante_id = $1 and m.delta > 0 order by m.creado_en desc limit 1`,
        [pv.varianteId],
      );
      expect(bitacora.quien).toBe(aux.userId);
    } finally {
      await ctxAux.close();
    }

    const almacen = await crearAdmin("almacen");
    const ctxAlm = await nuevoContexto(browser);
    try {
      const pg = await ctxAlm.newPage();
      await entrarPorPantalla(pg, almacen.email, almacen.password);
      await pg.goto(ruta);
      await expect(pg).toHaveURL(`${origen}/panel`);
    } finally {
      await ctxAlm.close();
    }
  });
});

/**
 * B5 T9 · E2E de B/PV-06 por pantalla (T&C 6.9, viñeta «No aplicamos esta pena…»;
 * aviso 4 «Siempre») e inv:preventas/PV-09/12: la administradora da «Dar plazo
 * nuevo y avisarle» en el detalle del pedido (sección «Plazo nuevo para pagar el
 * saldo», B5 T8) y la BD hace lo de dar_plazo_nuevo_preventa (0049 §PV-06, B5 T7):
 * - antes de la pena: el saldo en gracia toma un plazo nuevo y se encola su aviso;
 * - después de la pena, con la pieza: se revierte la pena y el pedido vuelve a preventa;
 * - después de la pena, sin la pieza: se le ofrece devolverle todo lo adelantado.
 * B6 T10 (12): y vencida con una preventa todavía por llegar, el panel ya no ofrece registrar su
 * llegada ni cancelarla (caso 5).
 *
 * Proyecto `dinero` con la sesión de la administradora compartida (auth.setup): el
 * clic lo da ella; lo demás se prepara por la BD con `staff` (crearAdmin). Cada prueba
 * usa su propio producto: la fila y la pieza no se comparten (riesgo (e) de T9).
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes } from "./helpers/entorno";
import {
  apartar,
  crearPreventaProducto,
  disponible,
  enFila,
  renglonDe,
  verificar,
  type PreventaProducto,
} from "./helpers/fila";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { rpcComoPersonal } from "./helpers/pedido-confiable";
import { pedir, sql, type PedidoCreado } from "./helpers/pedido-y-pago";
import {
  confirmado,
  entregarAvisosSaldo,
  fijarRegla,
  terminosConL2,
  vencerSaldo,
  vencerUno,
} from "./helpers/preventas-bd";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";
import { formatearInstante } from "../src/lib/fechas";

test.use({ storageState: ESTADO_SESION });

const SECCION = "Plazo nuevo para pagar el saldo";
const BOTON = "Dar plazo nuevo y avisarle";
/** El fin del plazo nuevo como lo escribe el aviso del panel (`fechaHoraPanel`, hora del Centro). */
const fechaPanel = (instante: Date) =>
  formatearInstante(instante.toISOString(), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const NOTA = "El sitio no le dejó subir su comprobante";
/** precio 1000 con anticipo del 50 % (crearPreventaProducto). */
const ANTICIPO = 500;

interface Caso {
  pv: PreventaProducto;
  p: PedidoCreado;
  pago: string;
}

/** Una RPC de preparación que debe salir bien. */
function ok<T = unknown>(r: { data: unknown; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data as T;
}

test.describe("E2E · B5 T9: «Dar plazo nuevo y avisarle» por pantalla (B/PV-06, T&C 6.9)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let staff: UsuarioPrueba;
  let l2: string;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    staff = await crearAdmin();
    l2 = await terminosConL2(true);
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  /** Preventa con su anticipo verificado, la llegada registrada (pieza apartada) y el plazo del saldo iniciado. */
  async function conPlazo(): Promise<Caso> {
    const pv = await crearPreventaProducto({ stock: 1 });
    const p = await apartar(pv.varianteId);
    await verificar(staff, p);
    ok(await rpcComoPersonal(staff, "registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }), "registrar_llegada");
    const [g] = await sql<{ id: string }>(
      "select id from public.pagos where pedido_id = $1 and concepto = 'saldo' order by creado_en desc limit 1",
      [p.id],
    );
    ok(await rpcComoPersonal(staff, "iniciar_plazo_liquidacion", { p_pago_id: g.id }), "iniciar_plazo_liquidacion");
    return { pv, p, pago: g.id };
  }

  /**
   * La pena real: plazo vencido hace 5 días (ya pasó la gracia), regla «retener» aceptada
   * con términos L2 y sus tres avisos entregados; `_vencer_preventa` corre en una
   * transacción que se confirma (la cola de otra suite no la toma a medio preparar).
   */
  async function conPena(): Promise<Caso> {
    const x = await conPlazo();
    const r = await confirmado(async (c) => {
      await vencerSaldo(x.pago, 5, c);
      await fijarRegla(x.p.id, { regla: "retener", acepto: true, version: l2 }, c);
      await entregarAvisosSaldo(x.p.id, x.pago, undefined, c);
      return vencerUno(x.p.id, x.pago, c);
    });
    expect(r, "se aplicó la pena").toBe("vencido");
    return x;
  }

  const seccion = (page: Page): Locator => page.getByRole("region", { name: SECCION });
  const insignia = (page: Page, numero: string): Locator =>
    page.getByRole("heading", { name: `Pedido #${numero}`, level: 1 }).locator("xpath=..");

  /** Llena la sección y pulsa el botón; el diálogo del panel se confirma a mano tras revisar lo que dice. */
  async function darPlazoNuevo(page: Page, causa: RegExp, dialogoDice: string) {
    const s = seccion(page);
    await expect(s).toBeVisible();
    await s.getByRole("radio", { name: causa }).check();
    await s.getByLabel("¿Qué pasó? (queda en la bitácora)").fill(NOTA);
    await s.getByRole("button", { name: BOTON }).click();
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText(dialogoDice);
    await dialogo.locator("[data-confirmar]").click();
  }

  /**
   * Tras la recarga, el aviso del panel. Con filtro: mientras React revela el streaming hay una
   * copia oculta del encabezado con su propio `[data-aviso-recarga]` vacío; luego se espera a que
   * asiente (como el `goto` de fixtures.ts), para que los demás selectores no vean dos copias.
   */
  async function avisoTrasRecarga(page: Page, aviso: string | RegExp) {
    await expect(page.locator("[data-aviso-recarga]").filter({ hasText: aviso })).toHaveText(aviso, {
      timeout: 30_000,
    });
    await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  }

  const finDeDiaEnSiete = async () =>
    (await sql<{ t: Date }>("select public._fin_de_dia(now() + interval '7 days') as t"))[0].t.getTime();

  /**
   * El plazo nuevo vence al fin del día de hoy + 7 (hora del Centro). Se mide ANTES del clic: si
   * la medianoche cae entre la medición y la acción, el plazo es el fin del día siguiente. Devuelve
   * el `vence_en` del saldo ya comprobado contra esos dos únicos valores válidos.
   */
  const DIA = 86_400_000;
  async function plazoNuevoValido(pago: string, finAntesDelClic: number): Promise<Date> {
    const vence = (await saldoDe(pago)).vence_en!;
    expect([finAntesDelClic, finAntesDelClic + DIA], "7 días desde hoy, al fin del día").toContain(vence.getTime());
    return vence;
  }

  /** auth uid de la administradora de la sesión compartida (auth.setup entra con QA_ADMIN_EMAIL). */
  async function idAdminSesion(): Promise<string> {
    const email = process.env.QA_ADMIN_EMAIL;
    expect(email, "Falta QA_ADMIN_EMAIL: es la cuenta con la que auth.setup guarda la sesión").toBeTruthy();
    const [u] = await sql<{ id: string }>("select id::text as id from auth.users where lower(email) = lower($1)", [
      email,
    ]);
    expect(u, "la administradora de la sesión existe en la base local").toBeTruthy();
    return u.id;
  }

  const saldoDe = async (pago: string) =>
    (
      await sql<{ estado: string; vence_en: Date | null; cerrado_en: Date | null; cerrado_motivo: string | null }>(
        "select estado::text, vence_en, cerrado_en, cerrado_motivo from public.pagos where id = $1",
        [pago],
      )
    )[0];

  const pedidoBd = async (id: string) =>
    (
      await sql<{ estado: string; cancelado_origen: string | null }>(
        "select estado::text, cancelado_origen from public.pedidos where id = $1",
        [id],
      )
    )[0];

  const bitacora = (pago: string, accion: string) =>
    sql<{ despues: Record<string, unknown>; actor: string | null }>(
      `select datos_despues as despues, actor_auth_uid::text as actor
         from public.auditoria_pedidos where registro_id = $1 and accion = $2 order by id`,
      [pago, accion],
    );

  test("1 · antes de la pena: el saldo en gracia toma un plazo nuevo y se encola su aviso", async ({ page }) => {
    test.setTimeout(120_000);
    const x = await conPlazo();
    await vencerSaldo(x.pago, 1); // venció ayer: está en los 3 días de gracia
    const venceViejo = (await saldoDe(x.pago)).vence_en!.getTime();

    await page.goto(`/panel/pedidos/${x.p.id}`);
    await aceptarConfirmaciones(page);
    const s = seccion(page);
    await expect(s).toBeVisible();
    await expect(s).not.toContainText("Su preventa ya se canceló por no liquidar a tiempo");
    await s.getByRole("radio", { name: "Falla nuestra" }).check();
    await s.getByLabel("¿Qué pasó? (queda en la bitácora)").fill(NOTA);
    const finAntes = await finDeDiaEnSiete();
    await s.getByRole("button", { name: BOTON }).click();

    // Tras la recarga: el aviso del panel (B5-bis T16: hasta qué fecha) y el pedido sigue en preventa.
    await avisoTrasRecarga(page, /^Listo: tiene plazo nuevo hasta el .+ y se le avisó por correo\.$/);
    const vence = await plazoNuevoValido(x.pago, finAntes);
    await avisoTrasRecarga(page, `Listo: tiene plazo nuevo hasta el ${fechaPanel(vence)} y se le avisó por correo.`);
    await expect(insignia(page, x.p.numero).getByText("Preventa", { exact: true })).toBeVisible();

    const g = await saldoDe(x.pago);
    expect(g).toMatchObject({ estado: "pendiente", cerrado_en: null, cerrado_motivo: null });
    expect(g.vence_en!.getTime(), "el plazo nuevo").not.toBe(venceViejo);
    const avisos = await sql<{ tipo: string; datos: Record<string, unknown> }>(
      "select tipo, datos from public.avisos where pedido_id = $1 and clave_idem like 'plazo_nuevo:%'",
      [x.p.id],
    );
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ tipo: "plazo_extendido", datos: { pago_id: x.pago, plazo_nuevo: true } });
    const [b] = await bitacora(x.pago, "PLAZO_NUEVO_PREVENTA");
    expect(b?.despues).toMatchObject({ causa: "falla_nuestra", nota: NOTA, revertida: false });
    expect(b?.actor, "lo hizo la administradora de la sesión").toBe(await idAdminSesion());
    expect((await pedidoBd(x.p.id)).estado).toBe("preventa_anticipo");
  });

  test("2 · después de la pena, con la pieza: se revierte y el pedido vuelve a preventa con el pago abierto (PV-09/12)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const x = await conPena();
    expect(await disponible(x.pv.varianteId), "la pena soltó la pieza").toBe(1);

    await page.goto(`/panel/pedidos/${x.p.id}`);
    // PV-09/12 con el vencimiento real: el renglón dice por qué se canceló.
    await expect(page.getByText("Cancelado · no se liquidó el saldo a tiempo")).toBeVisible();
    await expect(insignia(page, x.p.numero).getByText("Cancelado", { exact: true })).toBeVisible();
    await expect(seccion(page)).toContainText("Su preventa ya se canceló por no liquidar a tiempo");
    // Con el vencimiento real el pedido está cancelado: nada que no se pueda hacer con él.
    // B6 T10 (12): aquí su único renglón ya tenía la llegada registrada, así que estos dos botones no
    // aplicarían de todos modos; el caso 5 lo comprueba con un renglón todavía por llegar.
    await expect(page.getByRole("button", { name: "Registrar llegada de lo marcado" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Cancelar lo marcado…" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Cancelar pedido" })).toHaveCount(0);

    const finAntes = await finDeDiaEnSiete();
    await darPlazoNuevo(page, /Caso fortuito o fuerza mayor/, "Se revierte la pena");

    // B5-bis T16 (1): que se le volvió a apartar la pieza y hasta qué fecha.
    await avisoTrasRecarga(page, /^Listo: se revirtió la pena y se le volvió a apartar la pieza\. Tiene plazo nuevo hasta el /);
    const vence = await plazoNuevoValido(x.pago, finAntes);
    await avisoTrasRecarga(
      page,
      `Listo: se revirtió la pena y se le volvió a apartar la pieza. Tiene plazo nuevo hasta el ${fechaPanel(
        vence,
      )} y se le avisó por correo.`,
    );
    await expect(insignia(page, x.p.numero).getByText("Preventa", { exact: true })).toBeVisible();
    await expect(page.getByText("Cancelado · no se liquidó el saldo a tiempo")).toHaveCount(0);
    // Control: con el pedido vivo otra vez, la misma página sí ofrece cancelarlo (el localizador de
    // arriba no pasaba en vacío).
    await expect(page.getByRole("region", { name: "Cancelar pedido" })).toBeVisible();

    expect(await pedidoBd(x.p.id)).toEqual({ estado: "preventa_anticipo", cancelado_origen: null });
    const g = await saldoDe(x.pago);
    expect(g, "el pago de su saldo vuelve a estar abierto").toMatchObject({
      estado: "pendiente",
      cerrado_en: null,
      cerrado_motivo: null,
    });
    expect(g.vence_en!.getTime()).toBe(vence.getTime());
    expect(await disponible(x.pv.varianteId), "la pieza se le vuelve a apartar").toBe(0);
    const [b] = await bitacora(x.pago, "PLAZO_NUEVO_PREVENTA");
    expect(b?.despues).toMatchObject({ causa: "fuerza_mayor", nota: NOTA, revertida: true });
    expect(b?.actor, "lo hizo la administradora de la sesión").toBe(await idAdminSesion());
  });

  test("3 · después de la pena, sin la pieza: se le ofrece todo lo adelantado y aparece en Esperando elección", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const x = await conPena();
    // Otro pedido entra a la fila y el panel le aparta la pieza que soltó la pena («en turno»).
    const otro = await enFila(staff, x.pv.varianteId);
    ok(await rpcComoPersonal(staff, "registrar_llegada", { p_pedido_id: otro.id, p_item_ids: null }), "registrar_llegada");
    expect(await disponible(x.pv.varianteId), "el otro pedido apartó la pieza").toBe(0);

    await page.goto(`/panel/pedidos/${x.p.id}`);
    await darPlazoNuevo(page, /Falla nuestra/, "le ofrecemos devolverle todo lo que adelantó");

    // B5-bis T16 (1): que la pieza ya no estaba y cuánto se le ofreció devolver.
    await avisoTrasRecarga(
      page,
      "La pieza ya no estaba: no se aplica la pena y se le ofreció devolverle $500.00 de lo que adelantó. Se le avisó por correo para que elija reembolso o saldo a favor.",
    );
    await expect(insignia(page, x.p.numero).getByText("Cancelado", { exact: true })).toBeVisible();
    // Ya se le ofreció devolver lo adelantado: el detalle deja de ofrecer el plazo nuevo.
    await expect(seccion(page)).toHaveCount(0);
    expect((await pedidoBd(x.p.id)).estado).toBe("cancelado");
    // La pieza sigue con el otro pedido: no se le quita ni aparece una de más.
    expect(await disponible(x.pv.varianteId), "nada vuelve al inventario").toBe(0);
    expect(await renglonDe(otro.id, x.pv.varianteId), "el otro pedido conserva su pieza").toMatchObject({
      piezas_apartadas: 1,
      llegada: true,
      cancelado: false,
    });

    const comps = await sql<{ id: string; estado: string; monto: string }>(
      `select id, estado::text, (monto_de_pago + monto_de_saldo)::text as monto
         from public.compensaciones where pedido_id = $1 and causa = 'no_liquidado'
          and estado not in ('cancelada', 'sin_efecto', 'propuesta')`,
      [x.p.id],
    );
    expect(comps).toHaveLength(1);
    expect(comps[0].estado).toBe("esperando_eleccion");
    expect(Number(comps[0].monto), "todo el anticipo").toBe(ANTICIPO);
    const [b] = await bitacora(x.pago, "SIN_PENA_PREVENTA");
    expect(b?.despues).toMatchObject({ causa: "falla_nuestra", nota: NOTA, compensacion_id: comps[0].id });
    expect(b?.actor, "lo hizo la administradora de la sesión").toBe(await idAdminSesion());

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${x.p.id}`);
    // Al vencer también se le ofreció el envío que no se usó: se busca la tarjeta de la preventa.
    const tarjeta = page
      .getByRole("article", { name: `Pedido #${x.p.numero}` })
      .filter({ hasText: "Preventa no liquidada" });
    await expect(tarjeta).toHaveCount(1);
    await expect(tarjeta).toContainText("Esperando su elección");
    await expect(tarjeta).toContainText("$500.00");
  });

  test("4 · a11y: la sección nueva, antes y después de la pena, sin violaciones wcag2a/wcag2aa", async ({ page }) => {
    test.setTimeout(150_000);
    const antes = await conPlazo();
    await vencerSaldo(antes.pago, 1);
    const despues = await conPena();

    for (const [x, conPenaTexto] of [
      [antes, false],
      [despues, true],
    ] as const) {
      await page.goto(`/panel/pedidos/${x.p.id}`);
      const s = seccion(page);
      await expect(s).toBeVisible();
      if (conPenaTexto) await expect(s).toContainText("Su preventa ya se canceló por no liquidar a tiempo");
      const axe = await new AxeBuilder({ page }).include("#plazo-nuevo").withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations, conPenaTexto ? "después de la pena" : "antes de la pena").toEqual([]);
    }
  });

  test("5 · vencida con otra preventa todavía por llegar: ya no ofrece «Registrar llegada de lo marcado» ni «Cancelar lo marcado…» (B6 T10, 12)", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    // Dos preventas en el mismo pedido: A llega, B sigue por llegar (con saldo, como A).
    const a = await crearPreventaProducto({ stock: 1 });
    const b = await crearPreventaProducto({ stock: 0 });
    const p = await pedir([
      { variante_id: a.varianteId, cantidad: 1 },
      { variante_id: b.varianteId, cantidad: 1 },
    ]);
    await verificar(staff, p);
    const [ia] = await sql<{ id: string }>("select id from public.pedido_items where pedido_id = $1 and variante_id = $2", [
      p.id,
      a.varianteId,
    ]);
    ok(await rpcComoPersonal(staff, "registrar_llegada", { p_pedido_id: p.id, p_item_ids: [ia.id] }), "registrar_llegada");
    // El flujo de hoy solo abre el saldo cuando llegó todo; un pedido del sistema anterior («marcar
    // lista» por pedido) pudo abrirlo con B por llegar. Se arma ese estado con la misma función.
    await sql("select public._paso_lista($1)", [p.id]);
    const [g] = await sql<{ id: string }>(
      "select id from public.pagos where pedido_id = $1 and concepto = 'saldo' and estado = 'pendiente'",
      [p.id],
    );
    ok(await rpcComoPersonal(staff, "iniciar_plazo_liquidacion", { p_pago_id: g.id }), "iniciar_plazo_liquidacion");

    const llegada = page.getByRole("button", { name: "Registrar llegada de lo marcado" });
    const cancelarMarcado = page.getByRole("button", { name: "Cancelar lo marcado…" });
    // Control: antes de vencer, con B por llegar, la misma página sí los ofrece (no pasan en vacío).
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(insignia(page, p.numero).getByText("Preventa", { exact: true })).toBeVisible();
    await expect(llegada).toBeVisible();
    await expect(cancelarMarcado).toBeVisible();

    const r = await confirmado(async (c) => {
      await vencerSaldo(g.id, 5, c);
      await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
      await entregarAvisosSaldo(p.id, g.id, undefined, c);
      return vencerUno(p.id, g.id, c);
    });
    expect(r, "se aplicó la pena").toBe("vencido");
    expect((await pedidoBd(p.id)).estado).toBe("cancelado");
    const [rb] = await sql<{ llegada: Date | null; cancelacion_causa: string | null }>(
      "select llegada_registrada_en as llegada, cancelacion_causa from public.pedido_items where pedido_id = $1 and variante_id = $2",
      [p.id, b.varianteId],
    );
    expect(rb, "B nunca llegó y se canceló con el vencimiento").toEqual({ llegada: null, cancelacion_causa: "no_liquidado" });

    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(insignia(page, p.numero).getByText("Cancelado", { exact: true })).toBeVisible();
    await expect(page.getByText("Cancelado · no se liquidó el saldo a tiempo")).toHaveCount(2);
    await expect(llegada).toHaveCount(0);
    await expect(cancelarMarcado).toHaveCount(0);
    await expect(page.locator("#preventa").getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Cancelar pedido" })).toHaveCount(0);
  });
});

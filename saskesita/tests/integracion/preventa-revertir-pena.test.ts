/**
 * 3d · D6: el saldo se transfirió a tiempo pero el comprobante llegó tarde
 * (A.3 COH-27, RL-06; RLFPC 20 fr. VII). adjuntar_comprobante_panel (3b) llama
 * al hook ANTES de insertar el comprobante y solo si el pago está cerrado. Con
 * la fecha del estado de cuenta antes de la fecha límite, la pena se revierte y
 * el pago se reabre; la aprobación es la de siempre (aprobar_revision →
 * validar_pago_saldo). Sin pieza, «Registrar y compensar» devuelve anticipo +
 * saldo (§10 caso 28). Sin reversa, el pago se reabre como tardío (A.5).
 * Se SALTA sin Supabase local.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, enTransaccion, rpcComoPersonal, rpcServidor } from "../helpers/pedido-confiable";
import { compensacionesDe, pedidoDe, rondaDe, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  codigoDe,
  confirmado,
  datos,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  terminosConL2,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
  type RenglonPrueba,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import type { Render } from "@/lib/avisos/plantillas/componer";
import { cargarExtrasPedido } from "@/lib/datos/pedido-detalle-admin";
import { violacionesInvariantes } from "../helpers/invariantes";
import { LoQueSigue } from "@/components/pedido/LoQueSigue";
import { SALDO_CAIDO_EN_REVISION } from "@/lib/mi-pedido/reglas";
import type { MiPedido } from "@/lib/mi-pedido/tipos";

// B7-quater T1 ([2] y [3]): «Mi pedido» se pinta con lo que devuelve mi_pedido (HTML estático; las piezas
// de cliente, con sus acciones simuladas, como en tests/unit/lo-que-sigue-pago.test.ts).
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("@/lib/datos/acciones-mi-pedido", () => ({
  prepararSubidaAction: vi.fn(),
  confirmarSubidaAction: vi.fn(),
  pedirCodigoConfirmacionAction: vi.fn(),
  elegirCompensacionAction: vi.fn(),
  reclamarCreditoAction: vi.fn(),
  solicitarCodigoCancelacionAction: vi.fn(),
  cancelarCompraAction: vi.fn(),
  solicitarDevolucionAction: vi.fn(),
  confirmarRecibidoAction: vi.fn(),
  pedirEnvioExistenciaAction: vi.fn(),
}));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/datos/acciones-pedido", () => ({ iniciarPagoMercadoPagoAction: vi.fn() }));

/** «Lo que sigue» de «Mi pedido» por su enlace, con lo que devuelve mi_pedido. */
async function miPedidoHtml(p: PedidoPreventa): Promise<{ mi: MiPedido; html: string }> {
  const mi = (await rpcServidor<MiPedido | null>("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }))!;
  const ctx = { activo: true, whatsapp: "+52 744 000 1234", graciaDias: 3, haySesion: false };
  return { mi, html: renderToStaticMarkup(createElement(LoQueSigue, { mi, ctx })) };
}

const HAY_DB = credencialesPresentes();
const MIXTO: RenglonPrueba[] = [{ precio: 300 }, { precio: 1000, preventa: true, stock: 1 }];

describe.skipIf(!HAY_DB)("3d · reversa de la pena (0036 §D6)", () => {
  let jefa: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /**
   * Preventa vencida hace 4 días con la pena aplicada (o sin ella). La fecha
   * límite es vence_en + 3 de gracia = fin del día de ayer (hora del Centro).
   */
  async function vencida(
    opts: { pena?: boolean; renglones?: RenglonPrueba[]; antes?: (p: PedidoPreventa) => Promise<unknown> } = {},
  ): Promise<{ p: PedidoPreventa; pago: string }> {
    const p = await preventaVerificada(jefa, opts.renglones ?? [{ precio: 1000, preventa: true, stock: 1 }]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    await opts.antes?.(p);
    const pago = (await pagoSaldo(p.id))!.id as string;
    const r = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      if (opts.pena ?? true) {
        await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2 }, c);
        await entregarAvisosSaldo(p.id, pago, undefined, c);
      }
      return vencerUno(p.id, pago, c);
    });
    expect(r).toBe("vencido");
    return { p, pago };
  }

  const revertir = async (pago: string, fecha: string) =>
    (await sql<{ r: Fila | null }>("select public._revertir_pena_preventa($1, $2::date) as r", [pago, fecha]))[0].r;

  it("a tiempo y con pieza: se revierte, el pago se reabre y al aprobar la ronda se entrega", async () => {
    const x = await vencida();

    const r = await revertir(x.pago, fechaCentro(-2));

    expect(r).toEqual({ ok: true, revertida: true, resultado: "entregar" });
    expect(await pedidoDe(x.p.id)).toMatchObject({
      estado: "preventa_anticipo",
      cancelado_origen: null,
      credito_devuelto: false,
    });
    const [ren] = await renglonesDe(x.p);
    expect(ren).toMatchObject({ cancelado_en: null, cancelacion_causa: null, saldo: 500, piezas_apartadas: 1 });
    expect(await inventarioDe(x.p.varianteIds[0]), "la pieza vuelve a apartarse").toEqual({
      stock_actual: 1,
      stock_reservado: 1,
    });
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_en: null, cerrado_motivo: null });
    const envio = (await compensacionesDe(x.p.id)).find((c) => c.causa === "envio_no_prestado");
    expect(envio, "el envío sí se presta").toMatchObject({ estado: "cancelada" });

    // La ronda entra como cualquier otra y la dueña la aprueba (aprobar_revision llama a validar_pago_saldo).
    await conComprobante(x.pago);
    expect((await pedidoDe(x.p.id)).estado).toBe("por_validar");
    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: x.pago, aprobar: true }));
    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    expect(await inventarioDe(x.p.varianteIds[0]), "la pieza se vendió").toEqual({
      stock_actual: 0,
      stock_reservado: 0,
    });
  });

  it("a tiempo pero sin pieza: se revierte sin apartar y «Registrar y compensar» devuelve anticipo + saldo", async () => {
    const x = await vencida();
    await sql("update public.inventario set stock_actual = 0 where variante_id = $1", [x.p.varianteIds[0]]);

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true, resultado: "sin_pieza" });
    expect((await renglonesDe(x.p))[0]).toMatchObject({ cancelado_en: null, piezas_apartadas: 0, saldo: 500 });

    await conComprobante(x.pago);
    expect(codigoDe(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: x.pago, aprobar: true }))).toBe(
      "SIN_STOCK",
    );
    // B3 T7 (0047): la fecha de la transferencia no puede ser anterior al pedido. En la
    // prueba el pedido nace hoy y su saldo venció hace 4 días; en la vida real es de antes.
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [x.p.id]);
    datos(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: x.pago,
        p_comprobante_ids: await rondaDe(x.pago),
        p_monto_recibido: 500,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: fechaCentro(-2),
      }),
    );

    // Bolsa: anticipo 500 + envío 200 + saldo 500 (la de envío no prestado se canceló al revertir).
    const comp = (await compensacionesDe(x.p.id)).find((c) => c.causa === "cancelacion_con_pago");
    expect(comp).toMatchObject({ monto_de_pago: 1200, pago_id: x.pago, estado: "esperando_eleccion" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "aprobado" });
  });

  it("transferencia después de la fecha límite: no revierte; solo reabre el pago para el tardío", async () => {
    const x = await vencida();

    expect(await revertir(x.pago, fechaCentro(0))).toEqual({ ok: true, revertida: false, resultado: "tardio" });

    expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "preventa_vencida" });
    expect((await renglonesDe(x.p))[0].cancelacion_causa).toBe("no_liquidado");
    expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_en: null });
  });

  it("sin pena (regla de saldo a favor) no hay nada que revertir: también entra como tardío", async () => {
    const x = await vencida({ pena: false });
    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: false, resultado: "tardio" });
    expect((await pedidoDe(x.p.id)).estado).toBe("cancelado");
  });

  it("mixto: lo de existencia no ha salido, así que la preventa vuelve y todo sale junto", async () => {
    const x = await vencida({ renglones: MIXTO });
    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ resultado: "entregar" });

    expect((await pedidoDe(x.p.id)).estado).toBe("preventa_anticipo");
    const [, pre] = await renglonesDe(x.p);
    expect(pre).toMatchObject({ cancelado_en: null, saldo: 500, piezas_apartadas: 1 });
  });

  // El envío original ya se usó (o Logística ya prepara lo de existencia): la preventa no vuelve. El n.º 20
  // (enviado con la guía de lo de existencia) sí revierte: mixto-atrasado.test.ts.
  // B7-ter T1 (D-d; T&C 6.9 y el correo preventa_vencida: «Si ya habías transferido tu saldo antes del …
  // escríbenos con él y lo revisamos»): antes el pago seguía cerrado y el comprobante no entraba. Ahora se
  // reabre como tardío; «Registrar el pago y compensar» registra lo que llegó y lo devuelve (o lo abona) sin
  // tocar el pedido, que sigue con lo de existencia. Si fue a tiempo, además quita la pena: devuelve todo lo
  // adelantado por la preventa (anticipo + saldo) en una sola compensación «sin pena».
  describe("mixto vivo cuya preventa venció: el saldo transferido se registra y se devuelve (B7-ter T1, D-d)", () => {
    const adjuntar = async (pago: string, fecha: string) =>
      datos<Fila>(
        await jefa.sb.rpc("adjuntar_comprobante_panel", {
          p_pago_id: pago,
          p_ruta: null,
          p_nota: "Me mandó su comprobante por WhatsApp",
          p_sha256: null,
          p_fecha_transferencia: fecha,
        }),
      );
    const compensar = async (pago: string, fecha: string, modo = "registrar_y_compensar") =>
      jefa.sb.rpc("aprobar_revision", {
        p_pago_id: pago,
        p_comprobante_ids: await rondaDe(pago),
        p_monto_recibido: 500,
        p_referencia: null,
        p_modo: modo,
        p_fecha_transferencia: fecha,
      });
    /** Mixto vencido; la compra fue hace 30 días (la fecha de la transferencia no puede ser anterior). */
    async function mixtoVencido(estado: "enviado" | "en_preparacion" | "pagado", pena = true, renglones = MIXTO) {
      const x = await vencida({ renglones, pena });
      await sql("update public.pedidos set estado = $2, creado_en = now() - interval '30 days' where id = $1", [
        x.p.id,
        estado,
      ]);
      return x;
    }
    const ofrecida = async (pedidoId: string, comp: string) =>
      (
        await sql<{ datos: Fila }>(
          "select datos from public.avisos where pedido_id = $1 and tipo = 'compensacion_ofrecida' and clave_idem = $2",
          [pedidoId, `comp_of:${comp}`],
        )
      )[0]?.datos;
    const bolsaNegativa = async (pedidoId: string) =>
      (await sql<{ n: boolean }>("select (bp < 0 or bs < 0) as n from public._bolsa($1)", [pedidoId]))[0].n;
    const sinPena = async (pago: string) =>
      sql<{ d: Fila }>(
        "select datos_despues as d from public.auditoria_pedidos where tabla = 'pagos' and registro_id = $1 and accion = 'SIN_PENA_PREVENTA'",
        [pago],
      );
    /** B7-quater T1 ([3]): el saldo llegó a tiempo y no había nada retenido que devolver (regla «saldo a favor»). */
    const saldoATiempo = async (pago: string) =>
      sql<{ d: Fila }>(
        "select datos_despues as d from public.auditoria_pedidos where tabla = 'pagos' and registro_id = $1 and accion = 'SALDO_A_TIEMPO_PREVENTA'",
        [pago],
      );
    /** El correo «Elige cómo recibir tu dinero» de esa compensación, como lo arma el trabajador. */
    const correoOfrecida = async (comp: string) => {
      const [f] = await sql<{ render: Render }>(
        "select public._render_aviso(a) as render from public.avisos a where a.clave_idem = $1",
        [`comp_of:${comp}`],
      );
      return PLANTILLAS.compensacion_ofrecida(f.render, "https://saskesitashop.com.mx");
    };

    const rechazarRonda = async (pago: string) =>
      datos<Fila>(
        await jefa.sb.rpc("rechazar_revision", {
          p_pago_id: pago,
          p_comprobante_ids: await rondaDe(pago),
          p_motivo: "No se ve la referencia del banco",
          p_tipo: "otro",
        }),
      );
    const plazoNuevo = (pedidoId: string) =>
      jefa.sb.rpc("dar_plazo_nuevo_preventa", {
        p_pedido_id: pedidoId,
        p_causa: "falla_nuestra",
        p_nota: "El sitio no dejó subir el comprobante",
      });
    /** Lo existencia (300), una preventa pagada al 100 % (600) y la que cae (1000, anticipo 500 y saldo 500). */
    const MIXTO_PAGADA: RenglonPrueba[] = [
      { precio: 300 },
      { precio: 600, preventa: true, anticipoPct: 100 },
      { precio: 1000, preventa: true, stock: 1 },
    ];
    const vivas = async (pedidoId: string) =>
      (await compensacionesDe(pedidoId)).filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado as string));
    /**
     * Revisión 2 de B7-ter T1 (D-d): las invariantes del runbook (I1–I9) de este pedido. La compra se movió
     * 30 días atrás: el corte de I8 e I9 va antes. I1 marcaba «enviado con un comprobante en revisión».
     */
    const invariantesDe = async (numero: string) =>
      (await violacionesInvariantes(new Date(Date.now() - 60 * 86_400_000))).filter((v) => v.clave === numero);

    it("con la pena y lo de existencia ya enviado, a tiempo: registra el saldo y devuelve todo lo adelantado, sin pena", async () => {
      const x = await mixtoVencido("enviado");

      expect((await adjuntar(x.pago, fechaCentro(-2))).pena).toEqual({ ok: true, revertida: false, resultado: "tardio" });
      expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_en: null });
      expect(await rondaDe(x.pago)).toHaveLength(1);
      expect((await pedidoDe(x.p.id)).estado, "el pedido no se mueve").toBe("enviado");
      expect(await invariantesDe(x.p.numero), "la ronda del saldo caído no rompe I1").toEqual([]);
      // Revisión 2: el «Recibimos tu comprobante» no le dice «Tu pedido ya no vence»: se le devuelve.
      const [recibido] = await sql<{ render: Render }>(
        "select public._render_aviso(a) as render from public.avisos a where a.pedido_id = $1 and a.tipo = 'comprobante_recibido' and a.clave_idem = $2",
        [x.p.id, `comp:${x.pago}:1`],
      );
      expect(PLANTILLAS.comprobante_recibido(recibido.render, "https://saskesitashop.com.mx").parrafos.join(" ")).toBe(
        "Tu preventa ya se canceló porque su saldo no se liquidó a tiempo. Revisamos tu comprobante y, si tu transferencia nos llegó, te devolvemos ese dinero. Te avisamos por correo en cuanto lo revisemos.",
      );
      // B7-quater T1 ([2]): «Mi pedido» dice lo mismo que ese correo: ni «tu pedido ya no vence» ni «Avísale a
      // la tienda por WhatsApp que ya lo subiste» (lo subió la tienda).
      const enRevision = await miPedidoHtml(x.p);
      expect(enRevision.mi.pago, "mi_pedido trae el saldo en revisión").toMatchObject({ concepto: "saldo" });
      expect(enRevision.mi.pago?.ronda).toHaveLength(1);
      for (const t of SALDO_CAIDO_EN_REVISION) expect(enRevision.html).toContain(t);
      expect(enRevision.html).not.toContain("ya no vence");
      expect(enRevision.html).not.toContain("Avísale a la tienda por WhatsApp que ya lo subiste");
      expect(enRevision.mi.pago, "ella ya no sube ni reemplaza comprobantes de ese saldo").toMatchObject({
        puede_subir: false,
        puede_reemplazar: false,
      });
      // «✓ Aprobar» surtiría una preventa que ya no está en el pedido.
      expect(codigoDe(await compensar(x.pago, fechaCentro(-2), "surtir"))).toBe("PEDIDO_ESTADO_NO_VALIDABLE");

      const r = datos<Fila>(await compensar(x.pago, fechaCentro(-2)));

      expect(r).toMatchObject({ ok: true, causa: "no_liquidado", sin_pena: true });
      // B7-quater T1 ([3]): la caja «Cancelamos tu preventa» ya no dice «porque no recibimos tu saldo… antes
      // del …»: la dueña registró que sí entró a tiempo.
      const aTiempo = await miPedidoHtml(x.p);
      expect(aTiempo.mi.preventa_vencida).toMatchObject({ regla: "sin_pena" });
      expect(aTiempo.mi.compensaciones.find((c) => c.id === r.compensacion_id)).toMatchObject({ saldo_a_tiempo: true });
      expect(aTiempo.html).toContain("Revisamos tu comprobante: tu saldo nos llegó a tiempo.");
      expect(aTiempo.html).toContain(
        "No aplicamos la pena de tu preventa (cláusula 6.9): te devolvemos todo lo que adelantaste por ella.",
      );
      expect(aTiempo.html).not.toContain("porque no recibimos tu saldo");
      expect(await saldoATiempo(x.pago), "con lo retenido devuelto es SIN_PENA_PREVENTA").toEqual([]);
      const comps = (await compensacionesDe(x.p.id)).filter((c) => c.causa === "no_liquidado");
      expect(comps, "anticipo 500 + saldo 500, en una sola").toEqual([
        expect.objectContaining({
          id: r.compensacion_id,
          monto_de_pago: 1000,
          estado: "esperando_eleccion",
          nota: "Sin pena (cláusula 6.9): la transferencia del saldo fue a tiempo",
        }),
      ]);
      expect(await ofrecida(x.p.id, r.compensacion_id as string)).toMatchObject({ sin_pena: true });
      expect(await sinPena(x.pago)).toEqual([{ d: expect.objectContaining({ causa: "saldo_a_tiempo", monto: 1000 }) }]);
      expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "aprobado" });
      expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "enviado", cancelado_en: null });
      expect((await renglonesDe(x.p))[1].cancelacion_causa, "la preventa sigue cancelada").toBe("no_liquidado");
      expect(await bolsaNegativa(x.p.id), "I7: la bolsa no queda negativa").toBe(false);
      expect(await invariantesDe(x.p.numero)).toEqual([]);
    });

    it("con la pena, en preparación y tarde: registra el saldo y lo devuelve como pago tardío; la pena sigue", async () => {
      const x = await mixtoVencido("en_preparacion");

      expect((await adjuntar(x.pago, fechaCentro(0))).pena).toEqual({ ok: true, revertida: false, resultado: "tardio" });
      expect(await invariantesDe(x.p.numero), "la ronda del saldo caído no rompe I1").toEqual([]);
      const r = datos<Fila>(await compensar(x.pago, fechaCentro(0)));

      expect(r).toMatchObject({ ok: true, causa: "pago_tardio", sin_pena: false });
      expect((await compensacionesDe(x.p.id)).filter((c) => c.causa === "pago_tardio")).toEqual([
        expect.objectContaining({ monto_de_pago: 500, pago_id: x.pago, estado: "esperando_eleccion" }),
      ]);
      expect(await ofrecida(x.p.id, r.compensacion_id as string)).not.toHaveProperty("sin_pena");
      expect(await sinPena(x.pago)).toEqual([]);
      expect((await pedidoDe(x.p.id)).estado).toBe("en_preparacion");
      expect(await bolsaNegativa(x.p.id), "I7: la bolsa no queda negativa").toBe(false);
    });

    // B7-quater T1 ([3]): con «saldo a favor» no hubo pena ni nada retenido que devolver: lo adelantado ya
    // está en su saldo a favor y solo se devuelve el saldo. Antes decía «sin pena» (correo, bitácora, «Mi
    // pedido»): «No aplicamos la pena de tu preventa… te devolvemos todo lo que adelantaste por ella».
    it("con la regla «saldo a favor» y a tiempo: solo se devuelve el saldo; no dice «sin pena» y lo adelantado sigue en su saldo a favor", async () => {
      const x = await mixtoVencido("enviado", false);

      expect((await adjuntar(x.pago, fechaCentro(-2))).pena).toEqual({ ok: true, revertida: false, resultado: "tardio" });
      const r = datos<Fila>(await compensar(x.pago, fechaCentro(-2)));

      expect(r).toMatchObject({ ok: true, causa: "no_liquidado", sin_pena: false });
      expect((await compensacionesDe(x.p.id)).find((c) => c.id === r.compensacion_id)).toMatchObject({
        monto_de_pago: 500,
        opciones: ["reembolso", "credito"],
        estado: "esperando_eleccion",
        // La nota que ve la dueña en Reembolsos tampoco dice «Sin pena».
        nota: "El saldo se transfirió a tiempo: se le devuelve lo que transfirió; lo adelantado ya está en su saldo a favor.",
      });
      expect(await ofrecida(x.p.id, r.compensacion_id as string)).toEqual({
        compensacion_id: r.compensacion_id,
        saldo_a_tiempo: true,
        adelantado_en_saldo: true,
      });
      expect((await correoOfrecida(r.compensacion_id as string)).parrafos[0]).toBe(
        "Te devolvemos el saldo que nos transferiste; lo que adelantaste ya está en tu saldo a favor.",
      );
      expect(await sinPena(x.pago), "no hubo pena").toEqual([]);
      expect(await saldoATiempo(x.pago)).toEqual([
        { d: expect.objectContaining({ causa: "saldo_a_tiempo", monto: 500, compensacion_id: r.compensacion_id }) },
      ]);
      const { mi, html } = await miPedidoHtml(x.p);
      expect(mi.preventa_vencida).toMatchObject({ regla: "saldo_a_favor" });
      // La del vencimiento (la emitió el sistema) va primero; la del saldo es la que llegó a tiempo.
      expect(mi.compensaciones.filter((c) => c.causa === "no_liquidado").map((c) => c.saldo_a_tiempo)).toEqual([false, true]);
      expect(html).toContain("Revisamos tu comprobante: tu saldo nos llegó a tiempo.");
      expect(html).toContain("Te devolvemos el saldo que nos transferiste; lo que adelantaste ya está en tu saldo a favor.");
      expect(html).not.toContain("porque no recibimos tu saldo");
      expect(html).not.toContain("No aplicamos la pena");
      expect(html, "ya lo revisó la dueña: no ofrece el plazo nuevo").not.toContain("te damos un plazo nuevo");
      expect(await bolsaNegativa(x.p.id), "I7: la bolsa no queda negativa").toBe(false);
      expect(await invariantesDe(x.p.numero)).toEqual([]);
    });

    // Revisión de B7-ter T1 (1): rechazar el comprobante del saldo reabierto NO es el de un pedido abierto.
    // Antes movía el plazo a 48 h desde ahora (así un segundo comprobante tardío contaba como a tiempo: la
    // tienda devolvía la pena) y el correo le pedía otro comprobante con los datos bancarios.
    it("tarde, rechazado y adjuntado otra vez: el rechazo no recorre el plazo ni pide otro comprobante, y sigue siendo tardío", async () => {
      const x = await mixtoVencido("enviado");
      const antes = (await pagoSaldo(x.p.id))!;
      const recordatorio = async () =>
        (await sql<{ r: Date | null }>("select recordatorio_en as r from public.pagos where id = $1", [x.pago]))[0].r;
      const recordatorioAntes = await recordatorio();

      expect((await adjuntar(x.pago, fechaCentro(0))).pena).toEqual({ ok: true, revertida: false, resultado: "tardio" });
      expect(await rechazarRonda(x.pago)).toMatchObject({ ok: true, vence_en: null });

      const g = (await pagoSaldo(x.p.id))!;
      expect(g).toMatchObject({ estado: "pendiente", cerrado_en: null });
      expect((g.vence_en as Date).getTime(), "el plazo vencido no se recorre").toBe((antes.vence_en as Date).getTime());
      expect(await recordatorio(), "ni su recordatorio").toEqual(recordatorioAntes);
      expect((await pedidoDe(x.p.id)).estado).toBe("enviado");
      const [aviso] = await sql<{ datos: Fila; render: Render }>(
        "select a.datos, public._render_aviso(a) as render from public.avisos a where a.pedido_id = $1 and a.tipo = 'comprobante_rechazado'",
        [x.p.id],
      );
      expect(aviso.datos).toMatchObject({ preventa_caida: true });
      expect(aviso.datos).not.toHaveProperty("vence_en");
      const correo = PLANTILLAS.comprobante_rechazado(aviso.render, "https://saskesitashop.com.mx");
      expect(correo.asunto).toMatch(/^Revisamos tu comprobante/);
      expect(correo.parrafos.join(" ")).toContain("escríbenos un mensaje con una captura de tu comprobante: te devolvemos tu dinero.");
      expect(correo.parrafos.join(" ")).not.toMatch(/sube otro|CLABE/i);

      // El panel lo vuelve a adjuntar (ya abierto: no pasa por la reversa) y lo registra: sigue tarde.
      expect(await invariantesDe(x.p.numero), "rechazada, tampoco").toEqual([]);
      expect((await adjuntar(x.pago, fechaCentro(0))).pena).toBeNull();
      expect(await invariantesDe(x.p.numero), "adjuntado otra vez, tampoco").toEqual([]);
      const r = datos<Fila>(await compensar(x.pago, fechaCentro(0)));

      expect(r).toMatchObject({ ok: true, causa: "pago_tardio", sin_pena: false });
      expect((await vivas(x.p.id)).filter((c) => c.causa === "pago_tardio" || c.causa === "no_liquidado")).toEqual([
        expect.objectContaining({ causa: "pago_tardio", monto_de_pago: 500, pago_id: x.pago }),
      ]);
      expect(await sinPena(x.pago), "la pena retenida se queda").toEqual([]);
      expect(await bolsaNegativa(x.p.id)).toBe(false);
    });

    // Revisión de B7-ter T1 (1, punto 2): la fecha límite sale del vencimiento con que se cerró el saldo
    // (la bitácora del pago), no de pagos.vence_en: si algo lo recorre con el pago reabierto, no cambia.
    it("si algo recorre el plazo del saldo reabierto, la fecha límite sigue siendo la del vencimiento: tarde sigue tarde", async () => {
      const x = await mixtoVencido("en_preparacion");
      await adjuntar(x.pago, fechaCentro(0));
      await sql("update public.pagos set vence_en = now() + interval '2 days' where id = $1", [x.pago]);

      expect(datos<Fila>(await compensar(x.pago, fechaCentro(0)))).toMatchObject({ causa: "pago_tardio", sin_pena: false });
      expect(await sinPena(x.pago)).toEqual([]);
    });

    // Revisión de B7-ter T1 (2): la preventa «cayó» por su saldo: otra preventa del mismo mixto pagada al
    // 100 % sigue viva tras el vencimiento y no impide registrar el saldo (antes quedaba atorado).
    it("con otra preventa pagada al 100 % en el mismo mixto, enviado y a tiempo: devuelve lo adelantado de la que cayó, sin pena", async () => {
      const x = await mixtoVencido("enviado", true, MIXTO_PAGADA);
      expect((await renglonesDe(x.p)).map((i) => i.cancelacion_causa)).toEqual([null, null, "no_liquidado"]);

      expect((await adjuntar(x.pago, fechaCentro(-2))).pena).toEqual({ ok: true, revertida: false, resultado: "tardio" });
      expect(codigoDe(await compensar(x.pago, fechaCentro(-2), "surtir"))).toBe("PEDIDO_ESTADO_NO_VALIDABLE");
      const r = datos<Fila>(await compensar(x.pago, fechaCentro(-2)));

      expect(r).toMatchObject({ ok: true, causa: "no_liquidado", sin_pena: true });
      expect((await vivas(x.p.id)).filter((c) => c.causa === "no_liquidado")).toEqual([
        expect.objectContaining({ id: r.compensacion_id, monto_de_pago: 1000 }),
      ]);
      expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "enviado", cancelado_en: null });
      expect((await renglonesDe(x.p)).map((i) => i.cancelado_en === null), "la pagada al 100 % sigue").toEqual([true, true, false]);
      expect(await bolsaNegativa(x.p.id)).toBe(false);
    });

    it("con otra preventa pagada al 100 % en el mismo mixto, pagado y tarde: lo devuelve como pago tardío sin cancelar el pedido", async () => {
      const x = await mixtoVencido("pagado", true, MIXTO_PAGADA);

      expect((await adjuntar(x.pago, fechaCentro(0))).pena).toEqual({ ok: true, revertida: false, resultado: "tardio" });
      expect(await invariantesDe(x.p.numero), "pagado con la ronda del saldo caído: no rompe I1").toEqual([]);
      const r = datos<Fila>(await compensar(x.pago, fechaCentro(0)));

      expect(r).toMatchObject({ ok: true, causa: "pago_tardio", sin_pena: false });
      expect((await vivas(x.p.id)).map((c) => [c.causa, c.monto_de_pago])).toEqual([["pago_tardio", 500]]);
      expect(await pedidoDe(x.p.id)).toMatchObject({ estado: "pagado", cancelado_en: null });
      expect((await renglonesDe(x.p)).map((i) => i.cancelado_en === null)).toEqual([true, true, false]);
      expect(await bolsaNegativa(x.p.id)).toBe(false);
    });

    // Revisión de B7-ter T1 (3; T&C 6.9): la falla nuestra o la fuerza mayor siguen valiendo con el saldo
    // reabierto en un mixto vivo. Antes daba PEDIDO_CERRADO o PAGO_NO_PENDIENTE (y antes de D-d, sin
    // reabrir, devolvía lo adelantado).
    it("«Dar plazo nuevo» tras rechazar la ronda tardía: vuelve a cerrar el saldo y devuelve lo adelantado", async () => {
      const x = await mixtoVencido("enviado");
      await adjuntar(x.pago, fechaCentro(0));
      expect(codigoDe(await plazoNuevo(x.p.id))).toBe("COMPROBANTE_EN_REVISION");
      await rechazarRonda(x.pago);

      const r = datos<Fila>(await plazoNuevo(x.p.id));

      expect(r).toMatchObject({ ok: true, resultado: "devuelto", monto: 500, motivo: "sin_reversa" });
      expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_motivo: "mixto_vencido" });
      expect((await vivas(x.p.id)).filter((c) => c.causa === "no_liquidado")).toEqual([
        expect.objectContaining({ id: r.compensacion_id, monto_de_pago: 500 }),
      ]);
      expect((await pedidoDe(x.p.id)).estado).toBe("enviado");
      expect(datos<Fila>(await plazoNuevo(x.p.id))).toEqual({ ok: true, ya_aplicado: true });
    });

    it("«Dar plazo nuevo» tras registrar el pago tardío: devuelve además lo adelantado, una vez", async () => {
      const x = await mixtoVencido("enviado");
      await adjuntar(x.pago, fechaCentro(0));
      expect(datos<Fila>(await compensar(x.pago, fechaCentro(0)))).toMatchObject({ causa: "pago_tardio" });

      const r = datos<Fila>(await plazoNuevo(x.p.id));

      expect(r).toMatchObject({ ok: true, resultado: "devuelto", monto: 500, motivo: "saldo_registrado" });
      expect((await vivas(x.p.id)).map((c) => [c.causa, c.monto_de_pago]).sort()).toEqual([
        ["no_liquidado", 500],
        ["pago_tardio", 500],
      ]);
      expect(await bolsaNegativa(x.p.id)).toBe(false);
      expect(datos<Fila>(await plazoNuevo(x.p.id))).toEqual({ ok: true, ya_aplicado: true });
    });

    // Revisión de B7-ter T1 (4; D-a): la fecha de la transferencia decide si se quita la pena; una anterior a
    // la compra es un error de captura (FECHA_TRANSFERENCIA_INVALIDA) y no toca nada.
    it("la fecha de la transferencia no puede ser anterior a la compra: no adjunta ni quita la pena; el día de la compra, sí", async () => {
      const x = await mixtoVencido("pagado");
      const r = await jefa.sb.rpc("adjuntar_comprobante_panel", {
        p_pago_id: x.pago,
        p_ruta: null,
        p_nota: "Me mandó su comprobante por WhatsApp",
        p_sha256: null,
        p_fecha_transferencia: fechaCentro(-31),
      });
      expect(codigoDe(r)).toBe("FECHA_TRANSFERENCIA_INVALIDA");
      expect(await pagoSaldo(x.p.id)).toMatchObject({ estado: "pendiente", cerrado_motivo: "mixto_vencido" });
      expect(await rondaDe(x.pago)).toEqual([]);

      expect((await adjuntar(x.pago, fechaCentro(-30))).pena).toMatchObject({ revertida: true });
    });
  });

  it("dos preventas, una pagada al 100 %: al revertir vuelve lo ya vendido y al aprobar cada pieza sale una sola vez", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100 },
        { precio: 1000, preventa: true },
      ],
    });
    const [pagada, otra] = x.p.varianteIds;
    expect(await inventarioDe(pagada), "al vencer, la pagada se vendió").toEqual({ stock_actual: 9, stock_reservado: 0 });

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true, resultado: "entregar" });

    // Todo vuelve a como estaba al pasar a lista: las dos piezas apartadas.
    expect(await inventarioDe(pagada)).toEqual({ stock_actual: 10, stock_reservado: 1 });
    expect(await inventarioDe(otra)).toEqual({ stock_actual: 10, stock_reservado: 1 });
    expect((await renglonesDe(x.p)).map((r) => r.piezas_apartadas)).toEqual([1, 1]);

    await conComprobante(x.pago);
    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: x.pago, aprobar: true }));

    expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
    expect(await inventarioDe(pagada), "la pagada sale una sola vez").toEqual({ stock_actual: 9, stock_reservado: 0 });
    expect(await inventarioDe(otra)).toEqual({ stock_actual: 9, stock_reservado: 0 });
    const [mov] = await sql<{ n: number }>(
      "select coalesce(sum(delta), 0)::int as n from public.movimientos_inventario where pedido_id = $1 and variante_id = $2",
      [x.p.id, pagada],
    );
    expect(mov.n, "el libro neto de la pagada es una sola salida").toBe(-1);
  });

  it("dos preventas, una pagada al 100 %: cancelar tras revertir deja el inventario completo, sin reponer dos veces", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100 },
        { precio: 1000, preventa: true },
      ],
    });
    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ resultado: "entregar" });

    datos(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: x.p.id,
        p_motivo: CAUSA_PRUEBA,
        p_destino: "ofrecer_eleccion",
        p_constancia: null,
      }),
    );

    for (const v of x.p.varianteIds) {
      expect(await inventarioDe(v)).toEqual({ stock_actual: 10, stock_reservado: 0 });
    }
  });

  // B5-bis T15 (1): _vencer_preventa (B5 T12, 3) vende solo lo que el inventario tiene de una pagada
  // sin su pieza apartada; al revertir solo vuelve lo que de verdad se vendió (venta_web de ese pedido).
  it("una pagada al 100 % sin su pieza (legado): revertir no regresa lo que no se vendió y cancelar no deja piezas fantasma", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100, stock: 1 },
        { precio: 1000, preventa: true, stock: 1 },
      ],
      // Legado (relleno de la 0036): la pagada sin su pieza apartada; la única pieza la tiene otra clienta.
      antes: (p) => sql("update public.pedido_items set piezas_apartadas = 0 where id = $1", [p.itemIds[0]]),
    });
    const [pagada, otra] = x.p.varianteIds;
    expect(await inventarioDe(pagada), "al vencer no se vendió: no había pieza libre").toEqual({
      stock_actual: 1,
      stock_reservado: 1,
    });

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true, resultado: "entregar" });
    expect(await inventarioDe(pagada), "no vuelve una pieza que no se vendió").toEqual({
      stock_actual: 1,
      stock_reservado: 1,
    });
    expect((await renglonesDe(x.p)).map((r) => r.piezas_apartadas)).toEqual([0, 1]);

    datos(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: x.p.id,
        p_motivo: CAUSA_PRUEBA,
        p_destino: "ofrecer_eleccion",
        p_constancia: null,
      }),
    );

    expect(await inventarioDe(pagada), "el inventario no gana piezas").toEqual({ stock_actual: 1, stock_reservado: 1 });
    expect(await inventarioDe(otra)).toEqual({ stock_actual: 1, stock_reservado: 0 });
    const [mov] = await sql<{ n: number }>(
      "select coalesce(sum(delta), 0)::int as n from public.movimientos_inventario where pedido_id = $1 and variante_id = $2",
      [x.p.id, pagada],
    );
    expect(mov.n, "el libro neto de la pagada queda en cero").toBe(0);
  });

  it("una pagada al 100 % que al vencer tomó una pieza libre: al revertir vuelve esa sola, apartada", async () => {
    const x = await vencida({
      renglones: [
        { precio: 600, preventa: true, anticipoPct: 100, cantidad: 2, stock: 2 },
        { precio: 1000, preventa: true, stock: 1 },
      ],
      // Legado: la pagada (2 piezas) sin apartado; una pieza la tiene otra clienta y la otra está libre.
      antes: async (p) => {
        await sql("update public.pedido_items set piezas_apartadas = 0 where id = $1", [p.itemIds[0]]);
        await sql("update public.inventario set stock_reservado = 1 where variante_id = $1", [p.varianteIds[0]]);
      },
    });
    const [pagada] = x.p.varianteIds;
    expect(await inventarioDe(pagada), "al vencer vendió la pieza libre").toEqual({ stock_actual: 1, stock_reservado: 1 });

    expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true });
    expect(await inventarioDe(pagada), "vuelve solo la que se vendió, apartada").toEqual({
      stock_actual: 2,
      stock_reservado: 2,
    });
    expect((await renglonesDe(x.p))[0].piezas_apartadas).toBe(1);
  });

  it("de punta a punta: adjuntar_comprobante_panel revierte la pena y deja la ronda por revisar", async () => {
    const x = await vencida();
    // La transferencia (hace 2 días) no puede ser anterior a la compra (B7-ter T1, D-a): la compra fue antes.
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [x.p.id]);

    const r = await jefa.sb.rpc("adjuntar_comprobante_panel", {
      p_pago_id: x.pago,
      p_ruta: null,
      p_nota: "Lo vi en mi banco: transferencia a tiempo",
      p_sha256: null,
      p_fecha_transferencia: fechaCentro(-2),
    });

    expect(datos<Fila>(r).pena).toMatchObject({ revertida: true, resultado: "entregar" });
    expect((await pedidoDe(x.p.id)).estado, "la ronda espera a la dueña").toBe("por_validar");
    expect(await rondaDe(x.pago)).toHaveLength(1);
  });

  // B7-bis T1 (4; borrador legal §3.6 aviso 4, T&C 6.9): «Mi pedido» dice por qué se canceló la preventa,
  // con la regla que se APLICÓ y solo lo de las preventas que se cayeron. Antes no había nada: solo
  // «Tu pedido está cancelado.». Con la reversa de la pena ya no sale; con el tardío (sin reversa), sí.
  describe("«Mi pedido» · preventa_vencida (B7-bis T1, 4)", () => {
    const miPedido = async (p: PedidoPreventa) =>
      (await rpcServidor<{ estado: string; preventa_vencida: Fila | null } | null>("mi_pedido", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
      }))!;
    const graciaDe = async (pago: string) =>
      (
        await sql<{ g: string }>(
          `select to_jsonb(vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int)) #>> '{}' as g
             from public.pagos where id = $1`,
          [pago],
        )
      )[0].g;

    it("con la pena: el motivo con la regla aplicada, lo adelantado y la fecha límite; la reversa lo quita", async () => {
      const x = await vencida();
      const [ren] = await renglonesDe(x.p);
      const [{ nombre }] = await sql<{ nombre: string }>("select producto_nombre as nombre from public.pedido_items where id = $1", [
        x.p.itemIds[0],
      ]);
      const m = await miPedido(x.p);
      expect(m.estado).toBe("cancelado");
      expect(m.preventa_vencida).toEqual({
        productos: [nombre],
        gracia_hasta: await graciaDe(x.pago),
        regla: "retener",
        pena_tope: "todo_lo_adelantado",
        adelantado: 500,
        minimo: 500,
      });
      expect(ren).toMatchObject({ cancelacion_causa: "no_liquidado" });

      expect(await revertir(x.pago, fechaCentro(-2))).toMatchObject({ revertida: true });
      expect((await miPedido(x.p)).preventa_vencida).toBeNull();
    });

    it("sin la pena: regla saldo_a_favor; con el tardío (sin reversa) sigue diciendo el motivo", async () => {
      const x = await vencida({ pena: false });
      expect((await miPedido(x.p)).preventa_vencida).toMatchObject({ regla: "saldo_a_favor", adelantado: 500 });

      const y = await vencida();
      expect(await revertir(y.pago, fechaCentro(0))).toMatchObject({ revertida: false, resultado: "tardio" });
      expect((await miPedido(y.p)).preventa_vencida).toMatchObject({ regla: "retener", adelantado: 500 });
    });

    // Revisión de T1 (ronda 2): la regla aplicada salía solo del aviso `vencida:`, y mantenimiento_diario
    // (0046) borra los avisos enviados hace más de 180 días (aviso de privacidad §5: «Registro de los
    // correos que te mandamos: 180 días»). Sin el aviso, «Mi pedido» decía «Lo que pagaste ($X) ya está
    // en tu saldo a favor. No caduca.» aunque se aplicó la pena. Ahora sale de lo que no se purga.
    it("sin el aviso del vencimiento (mantenimiento_diario lo borra a los 180 días): sigue la regla que se aplicó", async () => {
      const con = await vencida();
      const sin = await vencida({ pena: false });
      const claves = [`vencida:${con.p.id}`, `vencida:${sin.p.id}`];
      const tras = await enTransaccion(async (c) => {
        await c.query("update public.avisos set enviado_en = now() - interval '200 days' where clave_idem = any($1)", [
          claves,
        ]);
        await c.query("select public.mantenimiento_diario()");
        const { rows } = await c.query<{ n: number }>(
          "select count(*)::int as n from public.avisos where clave_idem = any($1)",
          [claves],
        );
        expect(rows[0].n, "mantenimiento_diario borró los dos avisos del vencimiento").toBe(0);
        const regla = async (p: PedidoPreventa) =>
          (
            await c.query<{ r: string | null }>(
              "select public.mi_pedido($1, $2, null) #>> '{preventa_vencida,regla}' as r",
              [p.numero, p.token],
            )
          ).rows[0].r;
        return { con: await regla(con.p), sin: await regla(sin.p) };
      });
      expect(tras).toEqual({ con: "retener", sin: "saldo_a_favor" });
    });

    // Revisión de B7-ter T1: el detalle del panel lee la misma regla sin el aviso. El respaldo mira las
    // compensaciones, que la auxiliar no lee (RLS): con su sesión salía «retener» en lugar de «saldo a
    // favor». Se lee con el cliente de servidor que la página crea después de requiereRol.
    it("sin el aviso, el detalle de la auxiliar también ve «saldo a favor» (el respaldo se lee con el servidor)", async () => {
      const aux = await crearAdmin("auxiliar");
      const sin = await vencida({ pena: false });
      await sql("delete from public.avisos where clave_idem = $1", [`vencida:${sin.p.id}`]);
      const pagos = (await sql<{ id: string }>("select id from public.pagos where pedido_id = $1", [sin.p.id])).map(
        (g) => g.id,
      );
      expect((await cargarExtrasPedido(aux.sb, sin.p.id, pagos, admin()))!.reglaVencimiento).toBe("saldo_a_favor");
      expect((await cargarExtrasPedido(jefa.sb, sin.p.id, pagos, admin()))!.reglaVencimiento).toBe("saldo_a_favor");
    });

    // B7-ter T1 (1; problema [1]): la caja «Cancelamos tu preventa» promete sin fecha de fin «escríbenos:
    // no aplicamos la pena y te damos un plazo nuevo (cláusula 6.9)». _revertir_pena_preventa y
    // dar_plazo_nuevo_preventa sacaban la regla aplicada solo del aviso `vencida:`, que
    // mantenimiento_diario borra a los 180 días: pasado ese tiempo la dueña ya no podía quitar la pena
    // (sin reversa; SIN_PENA). Ahora las tres leen _regla_vencida_aplicada (0047).
    it("sin el aviso del vencimiento, la dueña todavía quita la pena: por el comprobante a tiempo y con el plazo nuevo", async () => {
      const porComprobante = await vencida();
      const porPlazo = await vencida();
      const claves = [`vencida:${porComprobante.p.id}`, `vencida:${porPlazo.p.id}`];
      const tras = await enTransaccion(async (c) => {
        await c.query("update public.avisos set enviado_en = now() - interval '200 days' where clave_idem = any($1)", [
          claves,
        ]);
        await c.query("select public.mantenimiento_diario()");
        const { rows } = await c.query<{ n: number }>(
          "select count(*)::int as n from public.avisos where clave_idem = any($1)",
          [claves],
        );
        expect(rows[0].n, "mantenimiento_diario borró los dos avisos del vencimiento").toBe(0);
        const reglas = await c.query<{ r: string }>(
          "select public._regla_vencida_aplicada(id) as r from public.pedidos where id = any($1) order by id",
          [[porComprobante.p.id, porPlazo.p.id]],
        );
        const revertida = (
          await c.query<{ r: Fila | null }>("select public._revertir_pena_preventa($1, $2::date) as r", [
            porComprobante.pago,
            fechaCentro(-2),
          ])
        ).rows[0].r;
        await c.query("select set_config('request.jwt.claims', $1, true)", [
          JSON.stringify({ sub: jefa.userId, role: "authenticated", aal: "aal1" }),
        ]);
        const plazo = (
          await c.query<{ r: Fila }>(
            "select public.dar_plazo_nuevo_preventa($1, 'falla_nuestra', 'El sitio no dejó subir el comprobante') as r",
            [porPlazo.p.id],
          )
        ).rows[0].r;
        return { reglas: reglas.rows.map((f) => f.r), revertida, plazo };
      });
      expect(tras.reglas).toEqual(["retener", "retener"]);
      expect(tras.revertida).toMatchObject({ revertida: true, resultado: "entregar" });
      expect(tras.plazo).toMatchObject({ ok: true, resultado: "plazo_nuevo", revertida: true });
    });

    it("mixto con una pagada al 100 %: solo nombra y cuenta la que se cayó", async () => {
      const x = await vencida({
        renglones: [
          { precio: 300 },
          { precio: 600, preventa: true, anticipoPct: 100 },
          { precio: 1000, preventa: true, stock: 1 },
        ],
      });
      const [{ nombre }] = await sql<{ nombre: string }>("select producto_nombre as nombre from public.pedido_items where id = $1", [
        x.p.itemIds[2],
      ]);
      const m = await miPedido(x.p);
      expect(m.estado).toBe("pagado");
      expect(m.preventa_vencida).toMatchObject({ productos: [nombre], adelantado: 500, minimo: 500 });

      // Revisión de T1: el correo del vencimiento dice lo mismo que la caja (§3.6: nombra y cuenta solo
      // la que se cayó). Antes nombraba también la pagada al 100 % y daba como pena $1,100.00.
      const [{ nombre: pagada }] = await sql<{ nombre: string }>(
        "select producto_nombre as nombre from public.pedido_items where id = $1",
        [x.p.itemIds[1]],
      );
      const [aviso] = await sql<{ tipo: "preventa_vencida" | "preventa_vencida_envio"; render: Render }>(
        "select a.tipo, public._render_aviso(a) as render from public.avisos a where a.clave_idem = 'vencida:' || $1",
        [x.p.id],
      );
      const correo = PLANTILLAS[aviso.tipo](aviso.render, "https://saskesita.test").parrafos.join(" ");
      expect(correo).toContain(`Cancelamos tu preventa de ${nombre} porque`);
      expect(correo).toContain("lo que adelantaste ($500.00) no se devuelve.");
      expect(correo).not.toContain(pagada);
      expect(correo).not.toContain("$1,100.00");
    });
  });
});

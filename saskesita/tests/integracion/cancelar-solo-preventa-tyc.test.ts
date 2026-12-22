/**
 * B5-bis T14 · Cancelar solo la preventa como prometen los T&C 8.1–8.3 y 7.4.
 *  - 8.2: «Puedes cancelar todo el pedido o, si tu pedido trae piezas en existencia y ya verificamos
 *    tu anticipo, solo tu preventa. Si ya te enviamos lo de existencia, en línea solo puedes cancelar
 *    la preventa; mientras revisamos un comprobante, escríbenos por WhatsApp o correo.» y «Tu
 *    cancelación cuenta desde que nos avisas o la pides, no desde que la confirmamos».
 *  - 8.3: «Si cancelas solo tu preventa, te devolvemos lo que pagaste por ella.»
 *  - 7.4: si el paquete regresa, «Si prefieres no recibirlo, puedes cancelar tu compra (cláusula 8)».
 * Los tres momentos en que la preventa sigue sin enviarse (o regresó) con lo de existencia fuera:
 *  1. el comprobante del saldo en revisión: solo el panel, con la constancia de que la clienta lo
 *     pidió (cancelar_solo_preventa_panel); «Registrar el pago y compensar» a secas ya no lo hace;
 *  2. el saldo ya aprobado, sin enviar: «Mi pedido» (cancelar_por_clienta) y el panel;
 *  3. el paquete de la preventa regresó (7.4): el panel; la pieza vuelve al inventario cuando se
 *     registra que el paquete volvió, y lo de existencia no se toca.
 * Se devuelve todo lo pagado por la preventa (anticipo + saldo) y el envío que ya no se usa; la fecha
 * del aviso decide si llegó a tiempo. Con el saldo aprobado y lo de existencia aún sin enviar,
 * también se puede cancelar solo la preventa (8.2: «ya verificamos tu anticipo»).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  codigoCancelacion,
  codigoDe,
  compensacionesDe,
  conRonda,
  datos,
  hoyCentro,
  i7Rotos,
  pagar,
  pedir,
  sql,
  tiposDeAviso,
  type Comp,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { atrasar, pagoSaldo, vencerSaldo } from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const NOTA = "Me escribió por WhatsApp: «ya no quiero la preventa, cancélenla»";
const GUIA_EXISTENCIA = "GUIA-T14-EX";

interface Mixto extends PedidoPrueba {
  clienta: UsuarioPrueba;
  /** El renglón de existencia ($300) y el de preventa ($100 al 50 %). */
  existencia: string;
  preventa: string;
}

interface Constancia {
  origen?: string;
  /** null = «Cuándo avisó» vacío: lo pone la base (B7-quater T1, [7]). */
  avisado?: string | null;
  tel?: boolean;
  nota?: string;
  monto?: number | null;
  fecha?: string | null;
  referencia?: string | null;
}

const hace = (horas: number) => new Date(Date.now() - horas * 3600_000).toISOString();
/**
 * B6 T10 (2): la fecha del aviso no puede ser anterior a la compra (AVISO_ANTERIOR_AL_PEDIDO). Las pruebas
 * avisan «hace horas» o en los días de gracia de un saldo atrasado: la compra se hizo un mes antes.
 */
const atrasarCompra = (pedidoId: string) =>
  sql("update public.pedidos set creado_en = creado_en - interval '30 days' where id = $1", [pedidoId]);
const vivas = (cs: Comp[]) => cs.filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado));
const suma = (cs: Comp[]) => cs.reduce((s, c) => s + c.monto_de_pago + c.monto_de_saldo, 0);

describe.skipIf(!HAY_DB)("B5-bis T14 · cancelar solo la preventa (T&C 8.1–8.3 y 7.4)", () => {
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Existencia $300 + preventa $100 con el anticipo verificado; con `enviada`, lo de existencia ya salió aparte. */
  async function mixto(enviada = true): Promise<Mixto> {
    const clienta = await crearUsuario();
    const p = await pedir([{ precio: 300 }, { precio: 100, preventa: true }], { clienta });
    await atrasarCompra(p.id);
    await pagar(jefa, p.pagoId);
    if (enviada) {
      await atrasar([p.itemIds[1]], 1);
      const cargo = datos<{ pago_id: string }>(
        await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
      );
      await pagar(jefa, cargo.pago_id);
      datos(
        await jefa.sb.rpc("enviar_lo_de_existencia", {
          p_pedido_id: p.id,
          p_paqueteria: "estafeta",
          p_guia: GUIA_EXISTENCIA,
        }),
      );
    }
    expect(await estadoDe(p.id)).toBe("preventa_anticipo");
    return { ...p, clienta, existencia: p.itemIds[0], preventa: p.itemIds[1] };
  }

  async function estadoDe(pedidoId: string): Promise<string> {
    return (await sql<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [pedidoId]))[0]
      .estado;
  }

  /** La preventa llega: nace el saldo pendiente ($50). */
  async function llega(p: Mixto): Promise<{ id: string; monto: number }> {
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: [p.preventa] }));
    const saldo = (await pagoSaldo(p.id))!;
    return { id: saldo.id as string, monto: Number(saldo.monto) };
  }

  /** La preventa llega y su saldo se aprueba («surtir»): el pedido queda pagado y la pieza vendida. */
  async function saldoAprobado(p: Mixto): Promise<string> {
    const saldo = await llega(p);
    await pagar(jefa, saldo.id);
    expect(await estadoDe(p.id)).toBe("pagado");
    return saldo.id;
  }

  /** «Cancelar solo la preventa (la clienta lo pidió)» del panel. */
  const cancelarPanel = (quien: UsuarioPrueba, p: Mixto, o: Constancia = {}) =>
    quien.sb.rpc("cancelar_solo_preventa_panel", {
      p_pedido_id: p.id,
      p_origen: o.origen ?? "whatsapp",
      p_avisado_en: o.avisado === undefined ? hace(3) : (o.avisado as string),
      p_telefono_coincide: o.tel ?? true,
      p_nota: o.nota ?? NOTA,
      p_monto_recibido: o.monto ?? null,
      p_referencia: o.referencia ?? null,
      p_fecha_transferencia: o.fecha ?? null,
    });

  /** «Cancelar la preventa» en «Mi pedido», con la sesión de la clienta. */
  const cancelarEnLinea = (p: Mixto) =>
    DB.rpc("cancelar_por_clienta", {
      p_numero: p.numero,
      p_token: null,
      p_auth_uid: p.clienta.userId,
      p_codigo: null,
      p_item_ids: [p.preventa],
    });

  const yaLasRecibi = (p: Mixto) =>
    DB.rpc("confirmar_recibido", { p_numero: p.numero, p_token: null, p_auth_uid: p.clienta.userId });

  async function miCancelacion(pedidoId: string) {
    return (
      await sql<{ c: { puede_cancelar: boolean; solo_preventa: boolean; existencia_enviada: boolean } }>(
        "select public._mi_pedido_cancelacion($1) as c",
        [pedidoId],
      )
    )[0].c;
  }

  async function renglonesDe(p: Mixto) {
    const filas = await sql<{ id: string; causa: string | null; cancelado_en: Date | null }>(
      "select id, cancelacion_causa as causa, cancelado_en from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    return { existencia: filas.find((f) => f.id === p.existencia)!, preventa: filas.find((f) => f.id === p.preventa)! };
  }

  async function cifrasDe(p: Mixto) {
    const [f] = await sql<{ envio: string; extra: string; guia: string | null; regreso: boolean; entregado: Date | null }>(
      `select pe.envio_costo::text as envio,
              coalesce((select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                         where g.pedido_id = pe.id and g.concepto = 'envio_extra' and g.estado = 'aprobado'), 0)::text as extra,
              pe.guia_tracking as guia, pe.regreso_pendiente_desde is not null as regreso, pe.entregado_en as entregado
         from public.pedidos pe where pe.id = $1`,
      [p.id],
    );
    return { envio: Number(f.envio), extra: Number(f.extra), guia: f.guia, regreso: f.regreso, entregado: f.entregado };
  }

  async function bolsaDe(pedidoId: string) {
    const [b] = await sql<{ bp: string; bs: string }>("select bp, bs from public._bolsa($1)", [pedidoId]);
    return Number(b.bp) + Number(b.bs);
  }

  /** Los puntos del pedido (neto de sus movimientos) y los de la cuenta de su clienta (nueva en cada prueba). */
  async function puntosDe(p: Mixto) {
    const [f] = await sql<{ pedido: string; cuenta: string }>(
      `select coalesce((select sum(delta) from public.movimientos_puntos where pedido_id = $1), 0)::text as pedido,
              coalesce((select puntos from public.cuenta_puntos where cliente_id = $2), 0)::text as cuenta`,
      [p.id, p.clienta.clienteId],
    );
    return { pedido: Number(f.pedido), cuenta: Number(f.cuenta) };
  }

  /** El saldo aprobado y el paquete de la preventa ya en camino (guía GUIA-T14-PV), con lo de existencia aparte. */
  async function enCamino(estado: "enviado" | "en_reparto" = "enviado", entregada = false): Promise<Mixto> {
    const p = await mixto();
    if (entregada) datos(await yaLasRecibi(p));
    await saldoAprobado(p);
    await sql("update public.pedidos set estado = $2::public.estado_pedido, guia_tracking = 'GUIA-T14-PV' where id = $1", [
      p.id,
      estado,
    ]);
    return p;
  }

  /** La fila de «Paquetes por volver» del pedido (la lista pide el rol del personal: se lee como la administradora). */
  async function porVolver(p: Mixto) {
    const lista = await jefa.sb.rpc("paquetes_por_volver");
    expect(lista.error, lista.error?.message).toBeNull();
    return (lista.data as { pedido_id: string; piezas: number; guia: string | null }[]).find((x) => x.pedido_id === p.id);
  }

  /** Lo que quedó: la revocación (lo pagado por la preventa) y el envío que ya no se usa. */
  async function compensacionesVivas(p: Mixto) {
    const cs = vivas(await compensacionesDe(p.id));
    return {
      todas: cs,
      revocacion: cs.filter((c) => c.causa === "revocacion"),
      envio: cs.filter((c) => c.causa === "envio_no_prestado"),
    };
  }

  describe("la constancia del panel (como cancelar_por_clienta_panel)", () => {
    it("sin medio, con aviso futuro, sin el teléfono o sin nota no hace nada; almacén y la clienta no pueden", async () => {
      const p = await mixto();
      await saldoAprobado(p);
      expect(codigoDe(await cancelarPanel(jefa, p, { origen: "llamada" }))).toBe("MOTIVO_INVALIDO");
      expect(codigoDe(await cancelarPanel(jefa, p, { avisado: new Date(Date.now() + 3600_000).toISOString() }))).toBe(
        "AVISO_FUTURO",
      );
      expect(codigoDe(await cancelarPanel(jefa, p, { tel: false }))).toBe("TELEFONO_NO_COINCIDE");
      expect(codigoDe(await cancelarPanel(jefa, p, { nota: "ok" }))).toBe("CONSTANCIA_REQUERIDA");
      expect(codigoDe(await cancelarPanel(almacen, p))).toBe("ROL_INSUFICIENTE");
      expect(codigoDe(await cancelarPanel(await crearUsuario(), p))).toBe("ROL_INSUFICIENTE");
      expect(await estadoDe(p.id)).toBe("pagado");
      expect((await renglonesDe(p)).preventa.causa).toBeNull();
      expect(await compensacionesDe(p.id)).toEqual([]);
    }, 180_000);

    // B6 T10 (2): la fecha del aviso decide FUERA_DE_PLAZO y queda como fecha de cancelación; antes de
    // la compra no puede ser. También en «Cancelar mi compra» del panel (cancelar_por_clienta_panel).
    it("un aviso anterior a la compra no se acepta (AVISO_ANTERIOR_AL_PEDIDO), ni aquí ni en «La clienta canceló…»", async () => {
      const p = await mixto();
      await saldoAprobado(p);
      const [{ creado }] = await sql<{ creado: Date }>("select creado_en as creado from public.pedidos where id = $1", [p.id]);
      const antes = new Date(creado.getTime() - 60_000).toISOString();
      expect(codigoDe(await cancelarPanel(jefa, p, { avisado: antes }))).toBe("AVISO_ANTERIOR_AL_PEDIDO");
      const porClienta = (avisado: string) =>
        jefa.sb.rpc("cancelar_por_clienta_panel", {
          p_pedido_id: p.id,
          p_origen: "whatsapp",
          p_avisado_en: avisado,
          p_telefono_coincide: true,
          p_nota: NOTA,
          p_item_ids: [p.preventa],
        });
      expect(codigoDe(await porClienta(antes))).toBe("AVISO_ANTERIOR_AL_PEDIDO");
      expect(await estadoDe(p.id)).toBe("pagado");
      expect((await renglonesDe(p)).preventa.causa).toBeNull();
      expect(await compensacionesDe(p.id)).toEqual([]);
      // En el mismo minuto de la compra sí vale: el panel manda «Cuándo avisó» sin segundos (con el campo
      // vacío manda nulo y la base pone now(), B7-quater T1). La compra, a la mitad del minuto. Cuenta
      // desde el aviso.
      await sql("update public.pedidos set creado_en = date_trunc('minute', creado_en) + interval '30.5 seconds' where id = $1", [
        p.id,
      ]);
      const [{ minuto }] = await sql<{ minuto: Date }>(
        "select date_trunc('minute', creado_en) as minuto from public.pedidos where id = $1",
        [p.id],
      );
      const mismoMinuto = minuto.toISOString();
      const r = datos<{ ok: boolean }>(await porClienta(mismoMinuto));
      expect(r.ok).toBe(true);
      expect((await renglonesDe(p)).preventa.cancelado_en!.toISOString()).toBe(mismoMinuto);
      // Y en «Cancelar solo la preventa (la clienta lo pidió)».
      const q = await mixto();
      await saldoAprobado(q);
      await sql("update public.pedidos set creado_en = date_trunc('minute', creado_en) + interval '30.5 seconds' where id = $1", [
        q.id,
      ]);
      const [{ minuto: mq }] = await sql<{ minuto: Date }>(
        "select date_trunc('minute', creado_en) as minuto from public.pedidos where id = $1",
        [q.id],
      );
      expect(datos<{ ok: boolean }>(await cancelarPanel(jefa, q, { avisado: mq.toISOString() })).ok).toBe(true);
      expect((await renglonesDe(q)).preventa.causa).toBe("revocacion");
    }, 240_000);

    // B6 T10 (3): sin lo de existencia vivo no es «solo la preventa»: es cancelar todo el pedido.
    // B7-quater T1 ([7] y [8]): «Cuándo avisó (vacío = ahora)» y «Fecha de la transferencia (vacío = hoy)»
    // llegan nulos: los pone la BASE (now() y hoy en la tienda con su reloj), no el navegador ni Next.
    it("sin «Cuándo avisó» ni la fecha de la transferencia (nulos): ahora y hoy, con el reloj de la base", async () => {
      const ahoraBase = async () =>
        (
          await sql<{ ahora: Date; hoy: string }>(
            "select now() as ahora, ((now() at time zone 'America/Mexico_City')::date)::text as hoy",
          )
        )[0];
      // Con el saldo aprobado.
      const p = await mixto();
      await saldoAprobado(p);
      const antes = await ahoraBase();
      expect(datos<{ ok: boolean }>(await cancelarPanel(jefa, p, { avisado: null }))).toMatchObject({ ok: true });
      const despues = await ahoraBase();
      const cancelado = (await renglonesDe(p)).preventa.cancelado_en!.getTime();
      expect(cancelado).toBeGreaterThanOrEqual(antes.ahora.getTime());
      expect(cancelado).toBeLessThanOrEqual(despues.ahora.getTime());

      // Con el comprobante del saldo en revisión y sin fecha guardada al adjuntarlo: la transferencia es de hoy.
      const q = await mixto();
      const saldo = await llega(q);
      await conRonda(jefa, saldo.id);
      await sql("update public.pagos set fecha_transferencia = null where id = $1", [saldo.id]);
      const antesQ = await ahoraBase();
      const r = datos<{ ok: boolean; solo_preventa: boolean }>(
        await cancelarPanel(jefa, q, { avisado: null, monto: saldo.monto, fecha: null }),
      );
      const despuesQ = await ahoraBase();
      expect(r).toMatchObject({ ok: true, solo_preventa: true });
      const [g] = await sql<{ fecha: string }>("select fecha_transferencia::text as fecha from public.pagos where id = $1", [
        saldo.id,
      ]);
      expect([antesQ.hoy, despuesQ.hoy]).toContain(g.fecha);
      const canceladoQ = (await renglonesDe(q)).preventa.cancelado_en!.getTime();
      expect(canceladoQ).toBeGreaterThanOrEqual(antesQ.ahora.getTime());
      expect(canceladoQ).toBeLessThanOrEqual(despuesQ.ahora.getTime());
      expect(await i7Rotos()).toEqual([]);
    }, 240_000);

    it("sin piezas de existencia vivas responde SIN_EXISTENCIA_VIVA sin tocar nada (ni la bitácora)", async () => {
      const clienta = await crearUsuario();
      const p = await pedir([{ precio: 100, preventa: true }], { clienta });
      await atrasarCompra(p.id);
      await pagar(jefa, p.pagoId);
      expect(await estadoDe(p.id)).toBe("preventa_anticipo");
      const q = { ...p, clienta, existencia: "", preventa: p.itemIds[0] };
      expect(codigoDe(await cancelarPanel(jefa, q))).toBe("SIN_EXISTENCIA_VIVA");
      expect(await estadoDe(p.id)).toBe("preventa_anticipo");
      expect(
        (await sql<{ causa: string | null }>("select cancelacion_causa as causa from public.pedido_items where id = $1", [
          q.preventa,
        ]))[0].causa,
      ).toBeNull();
      expect(await compensacionesDe(p.id)).toEqual([]);
      expect(
        await sql("select 1 from public.auditoria_pedidos where registro_id = $1 and accion = 'CANCELAR_SOLO_PREVENTA'", [p.id]),
      ).toEqual([]);
    }, 180_000);
  });

  describe("1 · con el comprobante del saldo en revisión (solo el panel, con constancia)", () => {
    it("«Registrar el pago y compensar» a secas ya no cancela la preventa: PEDIDO_ESTADO_NO_VALIDABLE sin tocar nada", async () => {
      const p = await mixto();
      const saldo = await llega(p);
      const ronda = await conRonda(jefa, saldo.id);
      expect(await estadoDe(p.id)).toBe("por_validar");
      const r = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: saldo.id,
        p_comprobante_ids: ronda,
        p_monto_recibido: saldo.monto,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: hoyCentro(),
      });
      expect(codigoDe(r)).toBe("PEDIDO_ESTADO_NO_VALIDABLE");
      expect(await estadoDe(p.id)).toBe("por_validar");
      expect((await pagoSaldo(p.id))!.estado).toBe("pendiente");
      expect((await renglonesDe(p)).preventa.causa).toBeNull();
      expect(await compensacionesDe(p.id)).toEqual([]);
      // En «Mi pedido» tampoco: mientras revisamos un comprobante, escríbenos (8.2).
      expect(await miCancelacion(p.id)).toMatchObject({ puede_cancelar: false, existencia_enviada: true });
      expect(codigoDe(await cancelarEnLinea(p))).toBe("SOLO_PREVENTA_CANCELABLE");
    }, 180_000);

    it("con la constancia registra el pago, cancela solo la preventa desde el aviso y devuelve anticipo + saldo + envío", async () => {
      for (const entregada of [false, true]) {
        const p = await mixto();
        if (entregada) datos(await yaLasRecibi(p));
        const saldo = await llega(p);
        await conRonda(jefa, saldo.id);
        expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 1 });
        const avisado = hace(5);

        // Registrar el pago es de la administradora; sin lo que llegó no hay cómo registrarlo.
        expect(codigoDe(await cancelarPanel(auxiliar, p, { avisado, monto: saldo.monto, fecha: hoyCentro() }))).toBe(
          "ROL_INSUFICIENTE",
        );
        expect(codigoDe(await cancelarPanel(jefa, p, { avisado, monto: null, fecha: hoyCentro() }))).toBe(
          "MOTIVO_INVALIDO",
        );
        expect(await estadoDe(p.id)).toBe("por_validar");

        const r = datos<{ ok: boolean; solo_preventa: boolean; compensacion_id: string }>(
          await cancelarPanel(jefa, p, { avisado, monto: saldo.monto, fecha: hoyCentro(), referencia: `T14-REF-${Date.now()}` }),
        );
        expect(r, `entregada: ${entregada}`).toMatchObject({ ok: true, solo_preventa: true });

        const c = await cifrasDe(p);
        expect(await estadoDe(p.id)).toBe(entregada ? "entregado" : "enviado");
        expect(c.guia).toBe(GUIA_EXISTENCIA);
        expect(c.regreso, "no espera un paquete de regreso").toBe(false);
        expect((await pagoSaldo(p.id))!.estado).toBe("aprobado");
        const rr = await renglonesDe(p);
        expect(rr.existencia.causa).toBeNull();
        expect(rr.preventa.causa).toBe("revocacion");
        expect(rr.preventa.cancelado_en!.toISOString(), "cuenta desde el aviso").toBe(avisado);
        expect(await inventarioDe(p.varianteIds[1]), "la pieza de la preventa vuelve a la venta").toEqual({
          stock_actual: 10,
          stock_reservado: 0,
        });

        const k = await compensacionesVivas(p);
        expect(suma(k.revocacion), "anticipo $50 + saldo $50").toBe(100);
        expect(suma(k.envio)).toBe(c.envio);
        expect(k.todas).toHaveLength(2);
        const rev = k.revocacion.find((x) => x.id === r.compensacion_id)!;
        expect(rev.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true, nota: NOTA, registrado_por: jefa.userId });
        expect(new Date(rev.constancia!.fecha as string).toISOString()).toBe(avisado);
        // Solo queda lo de existencia y el envío aparte, que sí se prestaron.
        expect(await bolsaDe(p.id)).toBe(300 + c.extra);

        const [b] = await sql<{ datos: Record<string, unknown> }>(
          `select datos_despues as datos from public.auditoria_pedidos
            where registro_id = $1 and accion = 'CANCELAR_SOLO_PREVENTA'`,
          [p.id],
        );
        expect(b?.datos, "la constancia queda en la bitácora").toMatchObject({
          momento: "comprobante_en_revision",
          constancia: { medio: "whatsapp", telefono_coincide: true, nota: NOTA },
        });
        expect(await tiposDeAviso(p.id)).toContain("cancelaste_tu_compra");
        expect(await i7Rotos()).toEqual([]);

        // Repetirlo no hace nada.
        expect(
          datos<{ ok: boolean; ya_cancelado: boolean }>(
            await cancelarPanel(jefa, p, { avisado, monto: saldo.monto, fecha: hoyCentro() }),
          ),
        ).toMatchObject({ ok: true, ya_cancelado: true });
        expect(vivas(await compensacionesDe(p.id))).toHaveLength(2);
      }
    }, 240_000);

    it("con otro comprobante en revisión (no el del saldo) responde COMPROBANTE_POR_REVISAR, y «Registrar el pago y compensar» sigue en PEDIDO_ESTADO_NO_VALIDABLE", async () => {
      const p = await mixto();
      await saldoAprobado(p);
      // Un cobro aparte con su comprobante en revisión (sembrado directo: en un pedido pagado o enviado
      // ya no se sube) y, ya en camino, el paquete de la preventa.
      const [{ id: extra }] = await sql<{ id: string }>(
        `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
         values ($1, 'transferencia_manual', 150, 'pendiente', 'envio_extra') returning id`,
        [p.id],
      );
      await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
      const ronda = (
        await sql<{ id: string }>(
          `insert into public.comprobantes (pago_id, origen, nota)
           values ($1, 'panel', 'Comprobante de prueba (T14)') returning id`,
          [extra],
        )
      ).map((x) => x.id);
      await sql("update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-T14-PV' where id = $1", [p.id]);
      expect(codigoDe(await cancelarPanel(jefa, p))).toBe("COMPROBANTE_POR_REVISAR");
      const r = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: extra,
        p_comprobante_ids: ronda,
        p_monto_recibido: 150,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: hoyCentro(),
      });
      expect(codigoDe(r)).toBe("PEDIDO_ESTADO_NO_VALIDABLE");
      expect(await estadoDe(p.id)).toBe("enviado");
      expect((await renglonesDe(p)).preventa.causa).toBeNull();
      expect(await compensacionesDe(p.id)).toEqual([]);
    }, 180_000);

    it("si llegó menos que el saldo dice qué hacer (SALDO_INCOMPLETO_SOLO_PREVENTA) sin tocar nada; tras rechazar la ronda por lo que falta, cancela y devuelve también lo que llegó", async () => {
      const p = await mixto();
      const saldo = await llega(p);
      const ronda = await conRonda(jefa, saldo.id);
      const llego = saldo.monto - 20;
      expect(codigoDe(await cancelarPanel(jefa, p, { monto: llego, fecha: hoyCentro() }))).toBe(
        "SALDO_INCOMPLETO_SOLO_PREVENTA",
      );
      expect(await estadoDe(p.id)).toBe("por_validar");
      expect((await pagoSaldo(p.id))!.estado).toBe("pendiente");
      expect((await renglonesDe(p)).preventa.causa).toBeNull();
      expect(await compensacionesDe(p.id)).toEqual([]);

      // Lo que dice el mensaje: rechazar la ronda con lo que falta y después cancelar solo la preventa.
      const r = await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: saldo.id,
        p_comprobante_ids: ronda,
        p_motivo: "Llegó solo una parte del monto",
        p_tipo: "monto_incompleto",
        p_faltante: 20,
      });
      expect(r.error, r.error?.message).toBeNull();
      expect(await estadoDe(p.id)).toBe("preventa_anticipo");
      const avisado = hace(2);
      const x = datos<{ ok: boolean }>(await cancelarPanel(jefa, p, { avisado }));
      expect(x.ok).toBe(true);
      expect((await renglonesDe(p)).preventa.cancelado_en!.toISOString()).toBe(avisado);
      const c = await cifrasDe(p);
      expect(await estadoDe(p.id)).toBe("enviado");
      const k = await compensacionesVivas(p);
      expect(suma(k.todas), "anticipo $50 + lo que llegó del saldo + el envío que ya no se usa").toBe(
        50 + llego + c.envio,
      );
      expect(await bolsaDe(p.id)).toBe(300 + c.extra);
      expect(await i7Rotos()).toEqual([]);
    }, 240_000);
  });

  describe("2 · con el saldo ya aprobado y la preventa sin enviar", () => {
    it("«Mi pedido» lo ofrece y cancela solo la preventa: anticipo + saldo + envío, y la pieza vuelve a la venta", async () => {
      for (const entregada of [false, true]) {
        const p = await mixto();
        if (entregada) datos(await yaLasRecibi(p));
        await saldoAprobado(p);
        expect(await inventarioDe(p.varianteIds[1]), "vendida al aprobar el saldo").toEqual({
          stock_actual: 9,
          stock_reservado: 0,
        });
        expect(await miCancelacion(p.id)).toMatchObject({
          puede_cancelar: true,
          solo_preventa: true,
          existencia_enviada: true,
        });
        // Todo el pedido no: lo de existencia ya salió.
        expect(
          codigoDe(
            await DB.rpc("cancelar_por_clienta", {
              p_numero: p.numero,
              p_token: null,
              p_auth_uid: p.clienta.userId,
              p_codigo: null,
              p_item_ids: null,
            }),
          ),
        ).toBe("SOLO_PREVENTA_CANCELABLE");

        const r = datos<{ ok: boolean; total: boolean }>(await cancelarEnLinea(p));
        expect(r, `entregada: ${entregada}`).toMatchObject({ ok: true, total: false });

        const c = await cifrasDe(p);
        expect(await estadoDe(p.id)).toBe(entregada ? "entregado" : "enviado");
        expect(c.guia).toBe(GUIA_EXISTENCIA);
        expect(c.regreso).toBe(false);
        expect((await renglonesDe(p)).preventa.causa).toBe("revocacion");
        expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 0 });
        const k = await compensacionesVivas(p);
        expect(suma(k.revocacion), "anticipo $50 + saldo $50").toBe(100);
        expect(suma(k.envio)).toBe(c.envio);
        expect(await bolsaDe(p.id)).toBe(300 + c.extra);
        expect(await tiposDeAviso(p.id)).toEqual(expect.arrayContaining(["cancelaste_tu_compra", "tienda_cancelacion_clienta"]));
        expect(await i7Rotos()).toEqual([]);
        expect(datos<{ ya_cancelado: boolean }>(await cancelarEnLinea(p)).ya_cancelado).toBe(true);
      }
    }, 240_000);

    it("por enlace, con el código: cuenta desde que pidió el código, no desde que lo confirmó", async () => {
      const p = await mixto();
      await saldoAprobado(p);
      const { codigo } = await codigoCancelacion(p);
      const [{ pedido }] = await sql<{ pedido: Date }>(
        `select creado_en as pedido from public.codigos_acceso
          where pedido_id = $1 and proposito = 'cancelar_compra' order by creado_en desc limit 1`,
        [p.id],
      );
      datos(
        await DB.rpc("cancelar_por_clienta", {
          p_numero: p.numero,
          p_token: p.token,
          p_auth_uid: null,
          p_codigo: codigo,
          p_item_ids: [p.preventa],
        }),
      );
      const rr = await renglonesDe(p);
      expect(rr.preventa.causa).toBe("revocacion");
      expect(rr.preventa.cancelado_en!.getTime()).toBeLessThanOrEqual(pedido.getTime() + 1000);
    }, 180_000);

    it("desde el panel, con la constancia (la auxiliar también): lo mismo, con la constancia en la compensación y la bitácora", async () => {
      const p = await mixto();
      await saldoAprobado(p);
      const avisado = hace(26);
      const r = datos<{ ok: boolean; compensacion_id: string }>(await cancelarPanel(auxiliar, p, { avisado }));
      expect(r.ok).toBe(true);
      const rr = await renglonesDe(p);
      expect(rr.preventa.causa).toBe("revocacion");
      expect(rr.preventa.cancelado_en!.toISOString()).toBe(avisado);
      const k = await compensacionesVivas(p);
      expect(suma(k.revocacion)).toBe(100);
      expect(k.revocacion[0].constancia).toMatchObject({ medio: "whatsapp", registrado_por: auxiliar.userId });
      const [b] = await sql<{ datos: Record<string, unknown> }>(
        `select datos_despues as datos from public.auditoria_pedidos
          where registro_id = $1 and accion = 'CANCELAR_SOLO_PREVENTA'`,
        [p.id],
      );
      expect(b?.datos).toMatchObject({ momento: "saldo_aprobado", constancia: { nota: NOTA } });
      expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 0 });
      expect(await i7Rotos()).toEqual([]);
    }, 180_000);

    it("con lo de existencia sin enviar (8.2: anticipo verificado), cancela solo la preventa y lo de existencia sale con su envío", async () => {
      const p = await mixto(false);
      await saldoAprobado(p);
      expect(await miCancelacion(p.id)).toMatchObject({ puede_cancelar: true, solo_preventa: true, existencia_enviada: false });
      datos(await cancelarEnLinea(p));
      expect(await estadoDe(p.id)).toBe("pagado");
      expect((await renglonesDe(p)).preventa.causa).toBe("revocacion");
      expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 0 });
      const k = await compensacionesVivas(p);
      expect(suma(k.revocacion), "lo pagado por la preventa").toBe(100);
      expect(k.envio, "el envío sí se usa: lo de existencia sale con él").toEqual([]);
      const c = await cifrasDe(p);
      expect(await bolsaDe(p.id)).toBe(300 + c.envio);
      expect(await i7Rotos()).toEqual([]);
      // En preparación también.
      const q = await mixto(false);
      await saldoAprobado(q);
      await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [q.id]);
      datos(await cancelarEnLinea(q));
      expect(await estadoDe(q.id)).toBe("en_preparacion");
      expect(suma((await compensacionesVivas(q)).revocacion)).toBe(100);
    }, 240_000);
  });

  describe("3 · el paquete de la preventa regresó (7.4)", () => {
    /** Los avisos de «Elige cómo recibir tu dinero» del pedido, por compensación. */
    const ofertas = async (p: Mixto) =>
      (
        await sql<{ comp: string }>(
          `select datos->>'compensacion_id' as comp from public.avisos
            where pedido_id = $1 and tipo = 'compensacion_ofrecida' order by id`,
          [p.id],
        )
      ).map((x) => x.comp);

    // B6 T10 (1; T&C 8.7 «si ya te habíamos enviado el pedido, de que recibamos las piezas»): con el
    // paquete en camino no se ofrece ni se transfiere nada hasta registrar «Ya volvió» (o «No volvió»).
    it("cancelar todo sigue frenado (EXISTENCIA_YA_ENVIADA); el panel cancela solo la preventa, y el dinero y la pieza vuelven cuando vuelve el paquete", async () => {
      const p = await enCamino();
      const r1 = await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: p.id,
        p_motivo: "paquete_regreso",
        p_destino: "ofrecer_eleccion",
        p_constancia: { medio: "whatsapp", fecha: hoyCentro(), telefono_coincide: true, nota: NOTA },
        p_nota_interna: null,
      });
      expect(codigoDe(r1)).toBe("EXISTENCIA_YA_ENVIADA");
      // En camino, solo la administradora; «Mi pedido» no lo ofrece (ya salió).
      expect(codigoDe(await cancelarPanel(auxiliar, p))).toBe("ROL_INSUFICIENTE");
      expect(codigoDe(await cancelarEnLinea(p))).toBe("PEDIDO_CERRADO");
      // Revisión de T14: «Cancelar mi compra» del panel (cancelar_por_clienta_panel) trae constancia, pero no
      // es esta acción: en camino sigue sin cancelar renglones (ni la revisión ni la bitácora de esta).
      expect(
        codigoDe(
          await jefa.sb.rpc("cancelar_por_clienta_panel", {
            p_pedido_id: p.id,
            p_origen: "whatsapp",
            p_avisado_en: hace(3),
            p_telefono_coincide: true,
            p_nota: NOTA,
            p_item_ids: [p.preventa],
          }),
        ),
      ).toBe("PEDIDO_CERRADO");
      expect((await renglonesDe(p)).preventa.causa).toBeNull();
      const ex0 = await inventarioDe(p.varianteIds[0]);
      const bolsa0 = await bolsaDe(p.id);

      const r = datos<{ ok: boolean; solo_preventa: boolean; compensacion_id: string | null; reembolso_al_volver: boolean }>(
        await cancelarPanel(jefa, p),
      );
      expect(r).toMatchObject({ ok: true, solo_preventa: true, compensacion_id: null, reembolso_al_volver: true });
      const c = await cifrasDe(p);
      expect(await estadoDe(p.id)).toBe("enviado");
      expect(c.guia, "lo que sigue en camino es lo de existencia").toBe(GUIA_EXISTENCIA);
      expect(c.regreso, "«Paquete por volver»").toBe(true);
      expect((await renglonesDe(p)).preventa.causa).toBe("revocacion");
      expect(await inventarioDe(p.varianteIds[1]), "no vuelve hasta que vuelva el paquete").toEqual({
        stock_actual: 9,
        stock_reservado: 0,
      });
      // Nada que elegir ni que transferir todavía: el dinero sigue en la bolsa del pedido.
      expect(vivas(await compensacionesDe(p.id)), "sin compensación hasta «Ya volvió»").toEqual([]);
      expect(await ofertas(p)).toEqual([]);
      expect(await bolsaDe(p.id)).toBe(bolsa0);
      const [aviso] = await sql<{ datos: Record<string, unknown> }>(
        "select datos from public.avisos where pedido_id = $1 and tipo = 'cancelaste_tu_compra'",
        [p.id],
      );
      expect(aviso?.datos, "«Cancelaste tu compra» dice que se devuelve cuando vuelva el paquete").toMatchObject({
        reembolso_al_volver: true,
      });
      expect(await i7Rotos()).toEqual([]);

      const fila = await porVolver(p);
      expect(fila?.piezas, "solo la pieza de la preventa").toBe(1);
      // Revisión de T14: la guía es la del paquete que regresa, no la de lo de existencia (que ella conserva).
      expect(fila?.guia, "la guía del paquete que vuelve").toBe("GUIA-T14-PV");

      const v = datos<{ ok: boolean; compensacion_ids: string[] }>(
        await almacen.sb.rpc("registrar_regreso_paquete", {
          p_pedido_id: p.id,
          p_volvio: true,
          p_nota: "Regresó el paquete de la preventa",
        }),
      );
      expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 0 });
      expect(await inventarioDe(p.varianteIds[0]), "lo de existencia no se toca").toEqual(ex0);
      expect((await cifrasDe(p)).regreso).toBe(false);
      // Ahora sí: lo pagado por la preventa (anticipo + saldo) y el envío que ya no se usa, con la constancia.
      const k = await compensacionesVivas(p);
      expect(suma(k.revocacion), "anticipo $50 + saldo $50").toBe(100);
      expect(suma(k.envio)).toBe(c.envio);
      expect(k.todas.map((x) => x.estado)).toEqual(k.todas.map(() => "esperando_eleccion"));
      expect(k.revocacion[0].constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true, nota: NOTA });
      expect([...v.compensacion_ids].sort()).toEqual(k.todas.map((x) => x.id).sort());
      expect([...(await ofertas(p))].sort(), "«Elige cómo recibir tu dinero» de cada una").toEqual(
        k.todas.map((x) => x.id).sort(),
      );
      expect(await bolsaDe(p.id), "la bolsa cuadra: solo lo de existencia y el envío aparte").toBe(300 + c.extra);
      expect(await bolsaDe(p.id)).toBe(bolsa0 - 100 - c.envio);
      expect(await i7Rotos()).toEqual([]);
      // Registrarlo otra vez no crea nada.
      datos(await almacen.sb.rpc("registrar_regreso_paquete", { p_pedido_id: p.id, p_volvio: true, p_nota: "Otra vez" }));
      expect(vivas(await compensacionesDe(p.id))).toHaveLength(k.todas.length);
    }, 240_000);

    it("con lo de existencia ya entregado: el pedido queda entregado desde entonces, con el regreso pendiente de 1 pieza", async () => {
      const p = await enCamino("enviado", true);
      const [{ recibida }] = await sql<{ recibida: Date }>(
        "select existencia_entregada_en as recibida from public.pedidos where id = $1",
        [p.id],
      );
      datos(await cancelarPanel(jefa, p));
      const c = await cifrasDe(p);
      expect(await estadoDe(p.id)).toBe("entregado");
      expect(c.entregado?.toISOString(), "los 5 días hábiles de lo de existencia siguen contando").toBe(
        recibida.toISOString(),
      );
      expect(c.guia).toBe(GUIA_EXISTENCIA);
      expect(c.regreso).toBe(true);
      const fila = await porVolver(p);
      expect(fila?.piezas, "solo la pieza de la preventa; lo de existencia se queda con ella").toBe(1);
      expect(fila?.guia).toBe("GUIA-T14-PV");
      expect(vivas(await compensacionesDe(p.id))).toEqual([]);
      expect(await i7Rotos()).toEqual([]);
      datos(await almacen.sb.rpc("registrar_regreso_paquete", { p_pedido_id: p.id, p_volvio: true, p_nota: "Volvió completo" }));
      expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 10, stock_reservado: 0 });
      expect(await estadoDe(p.id)).toBe("entregado");
      expect(suma((await compensacionesVivas(p)).revocacion)).toBe(100);
      expect(await i7Rotos()).toEqual([]);
    }, 240_000);

    it("en reparto: igual que enviado (el paquete de la preventa regresa y lo de existencia sigue en camino)", async () => {
      const p = await enCamino("en_reparto");
      expect(codigoDe(await cancelarPanel(auxiliar, p))).toBe("ROL_INSUFICIENTE");
      datos(await cancelarPanel(jefa, p));
      const c = await cifrasDe(p);
      expect(await estadoDe(p.id)).toBe("enviado");
      expect(c.guia).toBe(GUIA_EXISTENCIA);
      expect(c.regreso).toBe(true);
      expect((await porVolver(p))?.piezas).toBe(1);
      expect(vivas(await compensacionesDe(p.id))).toEqual([]);
      expect(await inventarioDe(p.varianteIds[1])).toEqual({ stock_actual: 9, stock_reservado: 0 });
      expect(await i7Rotos()).toEqual([]);
      datos(await almacen.sb.rpc("registrar_regreso_paquete", { p_pedido_id: p.id, p_volvio: true, p_nota: "Volvió completo" }));
      expect(suma((await compensacionesVivas(p)).revocacion)).toBe(100);
    }, 240_000);

    // B6 T10 (1): «No volvió» sigue el camino del paquete perdido (T&C 7.3: «No tienes que esperar a que
    // la paquetería nos pague»): el inventario no se repone, pero lo que pagó se le ofrece igual.
    it("«No volvió»: el inventario no se repone, el regreso se cierra y se le ofrece lo que pagó por la preventa y el envío", async () => {
      const p = await enCamino();
      datos(await cancelarPanel(jefa, p));
      expect(vivas(await compensacionesDe(p.id))).toEqual([]);
      const r = datos<{ volvio: boolean; piezas: number; compensacion_ids: string[] }>(
        await almacen.sb.rpc("registrar_regreso_paquete", {
          p_pedido_id: p.id,
          p_volvio: false,
          p_nota: "La paquetería lo perdió",
        }),
      );
      expect(r).toMatchObject({ volvio: false, piezas: 0 });
      expect(await inventarioDe(p.varianteIds[1]), "la pieza no volvió").toEqual({ stock_actual: 9, stock_reservado: 0 });
      expect((await cifrasDe(p)).regreso).toBe(false);
      expect(await porVolver(p)).toBeUndefined();
      const c = await cifrasDe(p);
      const k = await compensacionesVivas(p);
      expect(suma(k.revocacion)).toBe(100);
      expect(suma(k.envio)).toBe(c.envio);
      expect(r.compensacion_ids).toHaveLength(k.todas.length);
      expect(await bolsaDe(p.id)).toBe(300 + c.extra);
      expect(await estadoDe(p.id)).toBe("enviado");
      expect(await i7Rotos()).toEqual([]);
    }, 240_000);
  });

  describe("los puntos: la preventa cancelada ya no suma (0036 E7b; revisión de T14)", () => {
    const movimientosDe = (p: Mixto) =>
      sql<{ delta: number; motivo: string }>(
        "select delta, motivo from public.movimientos_puntos where pedido_id = $1 order by creado_en, delta desc",
        [p.id],
      );

    it("con el saldo aprobado («Mi pedido»): de 4 puntos quedan 3; ni repetirlo ni recibir lo demás los cambia", async () => {
      const p = await mixto();
      await saldoAprobado(p);
      expect(await puntosDe(p), "floor(400 / 100)").toEqual({ pedido: 4, cuenta: 4 });
      datos(await cancelarEnLinea(p));
      expect(await puntosDe(p), "floor(300 / 100): lo de existencia").toEqual({ pedido: 3, cuenta: 3 });
      expect(await movimientosDe(p)).toEqual([
        { delta: 4, motivo: `Compra ${p.numero}` },
        { delta: -1, motivo: `Cancelación de preventa ${p.numero}` },
      ]);
      expect(datos<{ ya_cancelado: boolean }>(await cancelarEnLinea(p)).ya_cancelado).toBe(true);
      datos(await yaLasRecibi(p));
      expect(await estadoDe(p.id)).toBe("entregado");
      expect(await puntosDe(p)).toEqual({ pedido: 3, cuenta: 3 });
    }, 240_000);

    it("con lo de existencia sin enviar (sigue pagado) y luego en preparación: de 4 a 3", async () => {
      const p = await mixto(false);
      await saldoAprobado(p);
      expect(await puntosDe(p)).toEqual({ pedido: 4, cuenta: 4 });
      datos(await cancelarEnLinea(p));
      expect(await estadoDe(p.id)).toBe("pagado");
      expect(await puntosDe(p)).toEqual({ pedido: 3, cuenta: 3 });
      await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]);
      expect(await puntosDe(p)).toEqual({ pedido: 3, cuenta: 3 });
    }, 240_000);

    it("desde el panel con el paquete de vuelta (7.4): de 4 a 3, y registrar que volvió no los cambia", async () => {
      const p = await enCamino();
      expect(await puntosDe(p)).toEqual({ pedido: 4, cuenta: 4 });
      datos(await cancelarPanel(jefa, p));
      expect(await puntosDe(p)).toEqual({ pedido: 3, cuenta: 3 });
      datos(await almacen.sb.rpc("registrar_regreso_paquete", { p_pedido_id: p.id, p_volvio: true, p_nota: "Volvió completo" }));
      expect(await puntosDe(p)).toEqual({ pedido: 3, cuenta: 3 });
    }, 240_000);

    it("con el comprobante del saldo en revisión nunca gana los de la preventa: 3", async () => {
      const p = await mixto();
      const saldo = await llega(p);
      await conRonda(jefa, saldo.id);
      expect(await puntosDe(p)).toEqual({ pedido: 0, cuenta: 0 });
      datos(await cancelarPanel(jefa, p, { monto: saldo.monto, fecha: hoyCentro() }));
      expect(await puntosDe(p)).toEqual({ pedido: 3, cuenta: 3 });
    }, 240_000);
  });

  describe("«Tu cancelación cuenta desde que nos avisas» (8.2)", () => {
    it("aviso dentro de la gracia, registrado después de que el barrido ya habría vencido el saldo: reembolso completo y sin pena", async () => {
      const p = await mixto();
      const saldo = await llega(p);
      // Vence hace 5 días: la gracia (3 días) terminó anteayer. B7-bis T2: con 4 días terminaba
      // ayer a las 23:59:59 de la tienda y «fuera» (una hora después) caía en el futuro si la prueba
      // corría entre las 00:00 y la 01:00 de la tienda (pasó en la corrida de aceptación, 00:17).
      await vencerSaldo(saldo.id, 5);
      const [{ dentro, fuera }] = await sql<{ dentro: Date; fuera: Date }>(
        `select vence_en + interval '2 days' as dentro,
                vence_en + make_interval(days => coalesce(public._plazo('gracia_liquidar_dias'), 3)::int) + interval '1 hour' as fuera
           from public.pagos where id = $1`,
        [saldo.id],
      );
      expect(fuera.getTime()).toBeLessThan(Date.now());
      expect(codigoDe(await cancelarPanel(jefa, p, { avisado: fuera.toISOString() }))).toBe("FUERA_DE_PLAZO");

      datos(await cancelarPanel(jefa, p, { avisado: dentro.toISOString() }));
      const rr = await renglonesDe(p);
      expect(rr.preventa.causa).toBe("revocacion");
      expect(rr.preventa.cancelado_en!.toISOString()).toBe(dentro.toISOString());
      const k = await compensacionesVivas(p);
      expect(suma(k.revocacion), "todo el anticipo, sin pena").toBe(50);
      expect(k.todas.map((x) => x.causa)).not.toContain("no_liquidado");
      expect(await estadoDe(p.id)).toBe("enviado");
      expect(await i7Rotos()).toEqual([]);
    }, 180_000);
  });
});

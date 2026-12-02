/**
 * 3a · Bolsa del pedido (spec pedido confiable §9.6, I7), compensaciones,
 * bonificación fuera de la bolsa (A.4), saldo a favor con caducidad (A.5, H1)
 * y pago de $0. Lo que cambia datos corre en enTransaccion.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  bolsaCuadra,
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  errorSql,
  type PedidoPrueba,
  rpcComoPersonal,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const OPC = "{reembolso,credito}";

describe.skipIf(!HAY_DB)("3a · bolsa, compensaciones y saldo a favor", () => {
  let jefa: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let pagado: PedidoPrueba; // contado, registrada, aprobado
  let preventa: PedidoPrueba; // preventa, registrada, anticipo aprobado
  let invitada: PedidoPrueba; // contado, sin cuenta, aprobado
  let cero: PedidoPrueba; // contado sin aprobar (para el pago de $0)
  let totalPagado = 0;
  let rPreventa = 0;

  async function aprobar(p: PedidoPrueba) {
    await conComprobante(p.pagoId);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();
  }

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    clienta = await crearUsuario();
    pagado = await crearPedidoPrueba({ cliente: clienta });
    preventa = await crearPedidoPrueba({ cliente: clienta, preventa: true, precio: 1000 });
    invitada = await crearPedidoPrueba();
    cero = await crearPedidoPrueba({ stock: 5 });
    for (const p of [pagado, preventa, invitada]) await aprobar(p);
    totalPagado = Number(
      (await consultaPg<{ total: string }>("select total from public.pedidos where id = $1", [pagado.id]))[0].total,
    );
    rPreventa = (await bolsaCuadra(preventa.id)).r;
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("saldo nuevo: guarda el monto original y vence al año (Centro); con la bandera, no vence", async () => {
    await enTransaccion(async (c) => {
      const ins = (extra = "") =>
        c.query(
          `insert into public.saldos_a_favor (cliente_id, monto, origen${extra ? ", expira_en" : ""})
           values ($1, 100, 'otro'${extra}) returning monto_original,
             expira_en = ((now() at time zone 'America/Mexico_City')::date + interval '1 year')::date as un_anio,
             expira_en::text as expira`,
          [clienta.clienteId],
        );
      const normal = (await ins()).rows[0];
      expect(Number(normal.monto_original)).toBe(100);
      expect(normal.un_anio).toBe(true);
      const fija = (await ins(", '2030-01-31'")).rows[0];
      expect(fija.expira).toBe("2030-01-31");
      await c.query("select set_config('saskesita.saldo_sin_caducidad', 'on', true)");
      expect((await ins()).rows[0].expira).toBeNull();
    });
  });

  it("_bolsa: R es lo aprobado (monto_recibido si lo hay) y una bolsa nueva cuadra", async () => {
    const b = await bolsaCuadra(pagado.id);
    expect(b).toMatchObject({ r: totalPagado, s: 0, kp: 0, ks: 0, sr: 0, bp: totalPagado, bs: 0, ok: true });
    await enTransaccion(async (c) => {
      await c.query("update public.pagos set monto_recibido = monto + 50 where id = $1", [pagado.pagoId]);
      const { rows } = await c.query("select r, bp from public._bolsa($1)", [pagado.id]);
      expect(Number(rows[0].r)).toBe(totalPagado + 50);
    });
  });

  it("_crear_compensacion: bono solo en proveedor/retraso con bono_activo; una viva por renglón y por (pago, causa)", async () => {
    await enTransaccion(async (c) => {
      const [item] = (await c.query("select id from public.pedido_items where pedido_id = $1", [preventa.id])).rows;
      const k1 = (
        await c.query(`select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', 100, 0) as id`, [
          preventa.id,
        ])
      ).rows[0].id;
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{bono_activo}', 'true') where clave = 'compensaciones_preventa'",
      );
      const k2 = (
        await c.query(
          `select public._crear_compensacion($1, 'proveedor', '${OPC}', 50, 0, null, array[$2]::uuid[]) as id`,
          [preventa.id, item.id],
        )
      ).rows[0].id;
      const k3 = (
        await c.query(
          `select public._crear_compensacion($1, 'retraso', '{reembolso,credito,esperar}', 10, 0, null, null, 'propuesta') as id`,
          [preventa.id],
        )
      ).rows[0].id;
      const { rows } = await c.query(
        `select id, bono_pct, estado, propuesta_en is not null as propuesta, monto_base
           from public.compensaciones where id = any ($1::uuid[]) order by creado_en, id`,
        [[k1, k2, k3]],
      );
      const por = Object.fromEntries(rows.map((r) => [r.id, r]));
      expect(Number(por[k1].bono_pct)).toBe(0);
      expect(Number(por[k2].bono_pct)).toBe(10);
      expect(por[k3]).toMatchObject({ estado: "propuesta", propuesta: true });
      expect(Number(por[k1].monto_base)).toBe(100);
      const ren = await c.query("select compensacion_id from public.compensacion_renglones where pedido_item_id = $1", [
        item.id,
      ]);
      expect(ren.rows).toEqual([{ compensacion_id: k2 }]);
      expect(
        await errorSql(
          c,
          `select public._crear_compensacion($1, 'proveedor', '${OPC}', 1, 0, null, array[$2]::uuid[])`,
          [preventa.id, item.id],
        ),
      ).toMatch(/compensacion_renglones_pkey/);
      await c.query(`select public._crear_compensacion($1, 'pago_tardio', '${OPC}', 1, 0, $2)`, [
        preventa.id,
        preventa.pagoId,
      ]);
      expect(
        await errorSql(c, `select public._crear_compensacion($1, 'pago_tardio', '${OPC}', 1, 0, $2)`, [
          preventa.id,
          preventa.pagoId,
        ]),
      ).toMatch(/uq_compensaciones_pago_causa/);
    });
  });

  it("I7: lo pagado, el saldo aplicado y el saldo ya devuelto ponen tope (BOLSA_EXCEDIDA)", async () => {
    await enTransaccion(async (c) => {
      const crear = (pago: number, saldo: number, estado = "esperando_eleccion") =>
        errorSql(c, `select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', $2, $3, null, null, $4)`, [
          pagado.id,
          pago,
          saldo,
          estado,
        ]);
      expect(await crear(totalPagado + 1, 0)).toMatch(/BOLSA_EXCEDIDA/);
      expect(await crear(0, 1), "S = 0").toMatch(/BOLSA_EXCEDIDA/);
      await c.query("update public.pedidos set saldo_aplicado = 100 where id = $1", [pagado.id]);
      // reponer_credito_pedido ya devolvió 30 como saldo 'otro' (Sr): quedan 70.
      await c.query(
        "insert into public.saldos_a_favor (cliente_id, monto, origen, pedido_origen_id) values ($1, 30, 'otro', $2)",
        [clienta.clienteId, pagado.id],
      );
      expect(await crear(0, 71)).toMatch(/BOLSA_EXCEDIDA/);
      expect(await crear(0, 70)).toBeNull();
      // Una propuesta no cuenta hasta que se confirma.
      expect(await crear(totalPagado, 0, "propuesta")).toBeNull();
      expect(await crear(totalPagado, 0)).toBeNull();
      expect(
        await errorSql(
          c,
          "update public.compensaciones set estado = 'esperando_eleccion' where pedido_id = $1 and estado = 'propuesta'",
          [pagado.id],
        ),
      ).toMatch(/BOLSA_EXCEDIDA/);
      const { rows } = await c.query("select bp, bs from public._bolsa($1)", [pagado.id]);
      expect(rows[0]).toEqual({ bp: "0.00", bs: "0.00" });
    });
  });

  it("A.4: la bonificación va fuera de la bolsa al transferir", async () => {
    await enTransaccion(async (c) => {
      const id = (
        await c.query(`select public._crear_compensacion($1, 'cancelacion_con_pago', '{reembolso}', $2, 0) as id`, [
          pagado.id,
          totalPagado,
        ])
      ).rows[0].id;
      expect(
        await errorSql(
          c,
          `update public.compensaciones set estado = 'transferido', monto_transferir = $2 + 50, monto_bonificacion = 50
            where id = $1`,
          [id, totalPagado],
        ),
      ).toBeNull();
      expect(
        await errorSql(c, "update public.compensaciones set monto_bonificacion = 0 where id = $1", [id]),
      ).toMatch(/BOLSA_EXCEDIDA/);
    });
  });

  it("_emitir_credito (registrada): saldo con bono solo sobre V (sin envío) e idempotente", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{bono_activo}', 'true') where clave = 'compensaciones_preventa'",
      );
      const [item] = (
        await c.query("select id, anticipo_monto from public.pedido_items where pedido_id = $1", [preventa.id])
      ).rows;
      const v = Number(item.anticipo_monto);
      // Compensación total: lo pagado incluye el envío; el bono es solo sobre V.
      const id = (
        await c.query(
          `select public._crear_compensacion($1, 'proveedor', '${OPC}', $2, 0, null, array[$3]::uuid[]) as id`,
          [preventa.id, rPreventa, item.id],
        )
      ).rows[0].id;
      const s1 = (await c.query("select public._emitir_credito($1) as s", [id])).rows[0].s;
      const s2 = (await c.query("select public._emitir_credito($1) as s", [id])).rows[0].s;
      expect(s2).toBe(s1);
      const esperado = Math.round((rPreventa + Math.min(v, rPreventa) * 0.1) * 100) / 100;
      const { rows } = await c.query(
        `select s.monto, s.monto_original, s.origen, s.pedido_origen_id, s.expira_en is not null as vence,
                k.estado, k.saldo_id, k.monto_credito, k.opcion_elegida
           from public.compensaciones k join public.saldos_a_favor s on s.id = k.saldo_id where k.id = $1`,
        [id],
      );
      expect(Number(rows[0].monto)).toBe(esperado);
      expect(rows[0]).toMatchObject({
        origen: "otro",
        pedido_origen_id: preventa.id,
        vence: true,
        estado: "credito_emitido",
        saldo_id: s1,
        opcion_elegida: "credito",
      });
      expect(Number(rows[0].monto_credito)).toBe(esperado);
      const n = await c.query("select count(*)::int as n from public.saldos_a_favor where pedido_origen_id = $1", [
        preventa.id,
      ]);
      expect(n.rows[0].n).toBe(1);
    });
  });

  it("_emitir_credito: respeta monto_credito fijado y sin_caducidad; no emite desde un estado cerrado", async () => {
    await enTransaccion(async (c) => {
      const id = (
        await c.query(`select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', 100, 0) as id`, [
          pagado.id,
        ])
      ).rows[0].id;
      await c.query("update public.compensaciones set monto_credito = 123.45, sin_caducidad = true where id = $1", [
        id,
      ]);
      await c.query("select public._emitir_credito($1)", [id]);
      const { rows } = await c.query(
        "select s.monto, s.expira_en from public.compensaciones k join public.saldos_a_favor s on s.id = k.saldo_id where k.id = $1",
        [id],
      );
      expect(rows[0]).toEqual({ monto: "123.45", expira_en: null });
      const bandera = await c.query("select coalesce(current_setting('saskesita.saldo_sin_caducidad', true), '') as b");
      expect(bandera.rows[0].b, "la bandera regresa a su valor").toBe("");

      const cerrada = (
        await c.query(`select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', 10, 0) as id`, [
          pagado.id,
        ])
      ).rows[0].id;
      await c.query("update public.compensaciones set estado = 'cancelada' where id = $1", [cerrada]);
      expect((await c.query("select public._emitir_credito($1) as s", [cerrada])).rows[0].s).toBeNull();
    });
  });

  it("_emitir_credito (invitada): queda en credito_pendiente_cuenta, sin saldo", async () => {
    await enTransaccion(async (c) => {
      const id = (
        await c.query(`select public._crear_compensacion($1, 'cancelacion_con_pago', '${OPC}', 100, 0) as id`, [
          invitada.id,
        ])
      ).rows[0].id;
      expect((await c.query("select public._emitir_credito($1) as s", [id])).rows[0].s).toBeNull();
      const { rows } = await c.query("select estado, monto_credito, saldo_id from public.compensaciones where id = $1", [
        id,
      ]);
      expect(rows[0]).toEqual({ estado: "credito_pendiente_cuenta", monto_credito: "100.00", saldo_id: null });
    });
  });

  it("_aprobar_pago_sin_monto: solo $0; vende lo de contado; envio_extra fija la salida; idempotente", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, "select public._aprobar_pago_sin_monto($1)", [cero.pagoId])).toMatch(
        /PAGO_SIN_COMPROBANTE/,
      );
      await c.query("update public.pagos set monto = 0 where id = $1", [cero.pagoId]);
      await c.query("select public._aprobar_pago_sin_monto($1)", [cero.pagoId]);
      await c.query("select public._aprobar_pago_sin_monto($1)", [cero.pagoId]);
      const { rows } = await c.query(
        `select (select estado from public.pagos where id = $1) as pago,
                (select estado from public.pedidos where id = $2) as pedido,
                (select stock_actual from public.inventario where variante_id = $3) as actual,
                (select stock_reservado from public.inventario where variante_id = $3) as reservado,
                (select count(*)::int from public.movimientos_inventario where pedido_id = $2 and motivo = 'venta_web') as ventas`,
        [cero.pagoId, cero.id, cero.varianteId],
      );
      expect(rows[0]).toEqual({ pago: "aprobado", pedido: "pagado", actual: 4, reservado: 0, ventas: 1 });

      const extra = (
        await c.query(
          `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
           values ($1, 'transferencia_manual', 0, 'pendiente', 'envio_extra') returning id`,
          [preventa.id],
        )
      ).rows[0].id;
      await c.query("select public._aprobar_pago_sin_monto($1)", [extra]);
      const ex = await c.query(
        `select (select estado from public.pagos where id = $1) as pago,
                (select existencia_lista_envio_en is not null from public.pedidos where id = $2) as lista,
                (select estado from public.pedidos where id = $2) as pedido`,
        [extra, preventa.id],
      );
      expect(ex.rows[0]).toEqual({ pago: "aprobado", lista: true, pedido: "preventa_anticipo" });

      const saldo = (
        await c.query(
          `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
           values ($1, 'transferencia_manual', 0, 'pendiente', 'saldo') returning id`,
          [preventa.id],
        )
      ).rows[0].id;
      expect(await errorSql(c, "select public._aprobar_pago_sin_monto($1)", [saldo])).toMatch(
        /PEDIDO_ESTADO_NO_VALIDABLE/,
      );
    });
  });
});

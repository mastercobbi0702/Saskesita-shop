/**
 * 3a · Relleno de 0036 (spec pedido confiable §2.1 «Relleno», B1–B11, más
 * B12 de A.2) e informe genérico (B9; mapa §4.1).
 *
 * Cada caso arma el estado de legado dentro de una transacción (con
 * session_replication_role = replica, como estaban los datos antes de 0036),
 * corre _relleno_0036 SOLO sobre sus pedidos y se deshace.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  type PedidoPrueba,
  rpcComoPersonal,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const MOTIVO_48H = "Venció el plazo de 48 h para subir el comprobante";
const MOTIVO_VIEJO = "Venció el plazo (automático, sistema anterior)";

/** Escribe como el sistema anterior: sin triggers. */
async function legado(c: Client, texto: string, params: unknown[] = []) {
  await c.query("set local session_replication_role = replica");
  await c.query(texto, params);
  await c.query("set local session_replication_role = origin");
}

/** Fila de bitácora «pasó a cancelado/entregado» con fecha y actor dados. */
async function bitacora(c: Client, pedidoId: string, hacia: string, en: string, actor: string | null = null) {
  await c.query(
    `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, actor_auth_uid, creado_en)
     values ('pedidos', $1, 'UPDATE', '{"estado": "por_validar"}', jsonb_build_object('estado', $2::text), $3, $4)`,
    [pedidoId, hacia, actor, en],
  );
}

async function rellenar(c: Client, ids: string[]): Promise<Record<string, unknown>> {
  return (await c.query("select public._relleno_0036($1::uuid[]) as r", [ids])).rows[0].r;
}

describe.skipIf(!HAY_DB)("3a · relleno B1–B12 e informe", () => {
  let jefa: UsuarioPrueba;
  let u: UsuarioPrueba;
  const pv: PedidoPrueba[] = []; // preventas con anticipo aprobado (anon)
  let pvCuenta: PedidoPrueba; // preventa con anticipo aprobado de una clienta registrada

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    u = await crearUsuario();
    for (let i = 0; i < 3; i++) pv.push(await crearPedidoPrueba({ preventa: true, precio: 1000 }));
    pvCuenta = await crearPedidoPrueba({ cliente: u, preventa: true, precio: 1000 });
    for (const p of [...pv, pvCuenta]) {
      await conComprobante(p.pagoId);
      const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
      expect(r.error, r.error?.message).toBeNull();
    }
  }, 180_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("B11: el saldo de antes de 0036 guarda su monto original y nunca caduca; uno nuevo no se toca", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      await legado(
        c,
        `insert into public.saldos_a_favor (cliente_id, monto, origen, pedido_origen_id, expira_en)
         values ($1, 80, 'otro', $2, '2026-12-31')`,
        [u.clienteId, p.id],
      );
      await c.query("insert into public.saldos_a_favor (cliente_id, monto, origen, pedido_origen_id) values ($1, 20, 'otro', $2)", [
        u.clienteId,
        p.id,
      ]);
      const r = await rellenar(c, [p.id]);
      expect(r.b11_saldos).toBe(1);
      const { rows } = await c.query(
        "select monto::text, monto_original::text, expira_en is null as nunca from public.saldos_a_favor where pedido_origen_id = $1 order by monto",
        [p.id],
      );
      expect(rows).toEqual([
        { monto: "20.00", monto_original: "20.00", nunca: false },
        { monto: "80.00", monto_original: "80.00", nunca: true },
      ]);
    });
  });

  it("B4: el origen de cada cancelación sale de la fila de bitácora del paso a cancelado", async () => {
    const ps: Record<string, PedidoPrueba> = {};
    for (const k of ["v0035", "panel", "sinFila", "mp", "plazoViejo", "preventaVieja", "porId"]) {
      ps[k] = await crearPedidoPrueba();
    }
    await enTransaccion(async (c) => {
      const cancelar = (p: PedidoPrueba, motivo: string | null, extra = "") =>
        legado(c, `update public.pedidos set estado = 'cancelado', motivo_cancelacion = $2 ${extra} where id = $1`, [
          p.id,
          motivo,
        ]);
      await cancelar(ps.v0035, MOTIVO_48H, ", cancelado_en = '2026-11-20 10:00-06'");
      await bitacora(c, ps.v0035.id, "cancelado", "2026-11-20 10:00-06");
      await cancelar(ps.panel, "Lo pidió por WhatsApp");
      await bitacora(c, ps.panel.id, "cancelado", "2026-11-21 10:00-06", jefa.userId);
      await cancelar(ps.sinFila, null);
      await cancelar(ps.mp, "Reembolso/contracargo de Mercado Pago");
      await bitacora(c, ps.mp.id, "cancelado", "2026-11-22 10:00-06");
      await cancelar(ps.plazoViejo, null);
      await bitacora(c, ps.plazoViejo.id, "cancelado", "2026-11-01 12:00-06");
      await cancelar(ps.preventaVieja, null);
      await legado(c, "update public.pagos set estado = 'aprobado' where id = $1", [ps.preventaVieja.pagoId]);
      await bitacora(c, ps.preventaVieja.id, "cancelado", "2026-11-02 12:00-06");
      await cancelar(ps.porId, null, `, cancelado_por = '${jefa.userId}'`);

      const r = await rellenar(c, Object.values(ps).map((p) => p.id));
      expect(r.b4_cancelados).toBe(7);
      const { rows } = await c.query(
        `select id, cancelado_origen, motivo_cancelacion, cancelado_en from public.pedidos where id = any ($1::uuid[])`,
        [Object.values(ps).map((p) => p.id)],
      );
      const por = Object.fromEntries(rows.map((f) => [f.id, f]));
      expect(por[ps.v0035.id]).toMatchObject({ cancelado_origen: "plazo", motivo_cancelacion: MOTIVO_48H });
      expect(new Date(por[ps.v0035.id].cancelado_en).toISOString()).toBe("2026-11-20T16:00:00.000Z");
      expect(por[ps.panel.id].cancelado_origen).toBe("panel");
      expect(por[ps.sinFila.id].cancelado_origen).toBe("sistema_anterior");
      expect(por[ps.mp.id].cancelado_origen).toBe("sistema");
      expect(por[ps.plazoViejo.id]).toMatchObject({ cancelado_origen: "plazo", motivo_cancelacion: MOTIVO_VIEJO });
      expect(new Date(por[ps.plazoViejo.id].cancelado_en).toISOString()).toBe("2026-11-01T18:00:00.000Z");
      expect(por[ps.preventaVieja.id]).toMatchObject({
        cancelado_origen: "preventa_vencida",
        motivo_cancelacion: MOTIVO_VIEJO,
      });
      expect(por[ps.porId.id].cancelado_origen).toBe("panel");
    });
  });

  it("B3: los comprobantes de legado se reclasifican según su pago y su pedido", async () => {
    const ps: Record<string, PedidoPrueba> = {};
    for (const k of ["aprobado", "rechazado", "abierto", "plazoReciente", "plazoViejo", "panel"]) {
      ps[k] = await crearPedidoPrueba();
    }
    await enTransaccion(async (c) => {
      const comps = async (p: PedidoPrueba, n: number) => {
        for (let i = 0; i < n; i++) {
          await legado(
            c,
            `insert into public.comprobantes (pago_id, archivo_url, origen, subido_en)
             values ($1, $2, 'legado', now() - make_interval(hours => $3))`,
            [p.pagoId, `legado/${p.pagoId}-${i}.png`, 10 - i],
          );
        }
      };
      await comps(ps.aprobado, 1);
      await legado(c, "update public.pagos set estado = 'aprobado' where id = $1", [ps.aprobado.pagoId]);
      await comps(ps.rechazado, 1);
      await legado(c, "update public.pagos set estado = 'rechazado' where id = $1", [ps.rechazado.pagoId]);
      await comps(ps.abierto, 5);
      await comps(ps.plazoReciente, 2);
      await legado(
        c,
        "update public.pedidos set estado = 'cancelado', cancelado_origen = 'plazo', cancelado_en = now() - interval '2 days' where id = $1",
        [ps.plazoReciente.id],
      );
      await comps(ps.plazoViejo, 1);
      await legado(
        c,
        "update public.pedidos set estado = 'cancelado', cancelado_origen = 'plazo', cancelado_en = now() - interval '10 days' where id = $1",
        [ps.plazoViejo.id],
      );
      await comps(ps.panel, 1);
      await legado(
        c,
        "update public.pedidos set estado = 'cancelado', cancelado_origen = 'panel', cancelado_en = now() where id = $1",
        [ps.panel.id],
      );

      const r = await rellenar(c, Object.values(ps).map((p) => p.id));
      // aceptado 1 + rechazado 1 + sustituidos 2 + archivados 1 + 1 + 1; los que siguen en revisión no cuentan.
      expect(r.b3_comprobantes).toBe(7);
      const estados = async (p: PedidoPrueba) =>
        (
          await c.query(
            "select estado_revision, motivo_rechazo from public.comprobantes where pago_id = $1 order by subido_en desc",
            [p.pagoId],
          )
        ).rows;
      expect(await estados(ps.aprobado)).toEqual([{ estado_revision: "aceptado", motivo_rechazo: null }]);
      expect(await estados(ps.rechazado)).toEqual([
        { estado_revision: "rechazado", motivo_rechazo: "(sin motivo: sistema anterior)" },
      ]);
      expect((await estados(ps.abierto)).map((e) => e.estado_revision)).toEqual([
        "en_revision",
        "en_revision",
        "en_revision",
        "sustituido",
        "sustituido",
      ]);
      expect((await estados(ps.plazoReciente)).map((e) => e.estado_revision)).toEqual(["en_revision", "archivado"]);
      expect((await estados(ps.plazoViejo)).map((e) => e.estado_revision)).toEqual(["archivado"]);
      expect((await estados(ps.panel)).map((e) => e.estado_revision)).toEqual(["archivado"]);
    });
  });

  it("B2: el estado del pedido sigue a su ronda (I1)", async () => {
    const sinRonda = await crearPedidoPrueba();
    const conRonda = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      await legado(c, "update public.pedidos set estado = 'por_validar' where id = $1", [sinRonda.id]);
      await legado(c, "update public.pedidos set estado = 'pendiente_pago' where id = $1", [conRonda.id]);
      await legado(c, "insert into public.comprobantes (pago_id, archivo_url, origen) values ($1, $2, 'legado')", [
        conRonda.pagoId,
        `legado/${conRonda.pagoId}.png`,
      ]);
      const r = await rellenar(c, [sinRonda.id, conRonda.id]);
      expect(r).toMatchObject({ b2_a_pendiente: 1, b2_a_por_validar: 1 });
      const { rows } = await c.query("select id, estado from public.pedidos where id = any ($1::uuid[])", [
        [sinRonda.id, conRonda.id],
      ]);
      const por = Object.fromEntries(rows.map((f) => [f.id, f.estado]));
      expect(por).toEqual({ [sinRonda.id]: "pendiente_pago", [conRonda.id]: "por_validar" });
    });
  });

  it("B1: plazos de los pagos pendientes (transferencia, contra entrega y Mercado Pago)", async () => {
    const reciente = await crearPedidoPrueba();
    const casiVencido = await crearPedidoPrueba();
    const ce = await crearPedidoPrueba({ metodo: "contra_entrega" });
    const mp = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      // vence_en = null: desde 3b crear_pedido ya lo fija al crear; aquí se simula el legado.
      const edad = (p: PedidoPrueba, horas: number) =>
        legado(
          c,
          "update public.pagos set creado_en = now() - make_interval(hours => $2), vence_en = null where id = $1",
          [p.pagoId, horas],
        );
      await edad(reciente, 10);
      await edad(casiVencido, 47);
      await edad(ce, 10);
      await edad(mp, 2);
      await legado(c, "update public.pagos set tipo = 'mercadopago' where id = $1", [mp.pagoId]);
      await legado(c, "update public.pedidos set metodo_pago = 'mercadopago', estado = 'pendiente_pago' where id = $1", [
        mp.id,
      ]);
      const r = await rellenar(c, [reciente.id, casiVencido.id, ce.id, mp.id]);
      expect(r.b1_plazos).toBe(4);
      const { rows } = await c.query(
        `select id,
                vence_en = creado_en + interval '48 hours' as a_48h,
                vence_en = now() + interval '24 hours' as gracia_24h,
                vence_en = creado_en + interval '72 hours' as a_72h,
                vence_en = creado_en + interval '24 hours' as mp_24h
           from public.pagos where id = any ($1::uuid[])`,
        [[reciente.pagoId, casiVencido.pagoId, ce.pagoId, mp.pagoId]],
      );
      const por = Object.fromEntries(rows.map((f) => [f.id, f]));
      expect(por[reciente.pagoId].a_48h).toBe(true);
      expect(por[casiVencido.pagoId].gracia_24h).toBe(true);
      expect(por[ce.pagoId].a_72h).toBe(true);
      expect(por[mp.pagoId].mp_24h).toBe(true);
    });
  });

  it("B5: la preventa marcada aparta su pieza si alcanza, recibe su pago de saldo y la que no alcanza se lista", async () => {
    const [conPieza, sinPieza, liquidando] = pv;
    await enTransaccion(async (c) => {
      await legado(c, "update public.pedidos set preventa_lista_en = '2026-11-20 10:00-06' where id = $1", [conPieza.id]);
      await legado(c, "update public.pedidos set preventa_lista_en = '2026-11-21 10:00-06' where id = $1", [sinPieza.id]);
      await c.query("update public.inventario set stock_actual = 1 where variante_id = $1", [conPieza.varianteId]);
      // «Liquidar» viejo sin comprobante: pago de saldo pendiente y pedido en por_validar (0034:847).
      await legado(
        c,
        "update public.pedidos set preventa_lista_en = '2026-11-22 10:00-06', estado = 'por_validar' where id = $1",
        [liquidando.id],
      );
      await legado(
        c,
        `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
         values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo')`,
        [liquidando.id],
      );

      const r = await rellenar(c, [conPieza.id, sinPieza.id, liquidando.id]);
      expect(r).toMatchObject({ b5_apartados: 1, b5_saldos_creados: 2, b5_regresan: 1 });
      expect((r.b5_sin_pieza as string[]).some((t) => t.startsWith(sinPieza.numero))).toBe(true);

      const ap = await c.query(
        `select pi.piezas_apartadas, pi.llegada_registrada_en = pe.preventa_lista_en as registrada,
                (select stock_reservado from public.inventario where variante_id = $2) as reservado
           from public.pedido_items pi join public.pedidos pe on pe.id = pi.pedido_id where pi.pedido_id = $1`,
        [conPieza.id, conPieza.varianteId],
      );
      expect(ap.rows[0]).toEqual({ piezas_apartadas: 1, registrada: true, reservado: 1 });

      const saldos = await c.query(
        `select g.pedido_id, g.monto::text,
                g.vence_en = greatest(public._fin_de_dia(pe.preventa_lista_en + interval '7 days'), now() + interval '48 hours') as plazo
           from public.pagos g join public.pedidos pe on pe.id = g.pedido_id
          where g.pedido_id = any ($1::uuid[]) and g.concepto = 'saldo' and g.estado = 'pendiente'`,
        [[conPieza.id, sinPieza.id]],
      );
      expect(saldos.rows).toHaveLength(2);
      expect(saldos.rows.every((s) => s.monto === "500.00" && s.plazo)).toBe(true);

      const reg = await c.query(
        `select pe.estado, g.vence_en = public._fin_de_dia(now() + interval '7 days') as plazo
           from public.pedidos pe join public.pagos g on g.pedido_id = pe.id and g.concepto = 'saldo'
          where pe.id = $1`,
        [liquidando.id],
      );
      expect(reg.rows[0]).toEqual({ estado: "preventa_anticipo", plazo: true });
    });
  });

  it("B6: llegada prometida a fin de mes (60 días si no había fecha; la de compra si ya venció), anticipo mínimo y llegada registrada", async () => {
    const conFecha = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    const sinFecha = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    const vencida = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    await enTransaccion(async (c) => {
      await c.query("update public.productos set fecha_estimada_llegada = '2027-03-10' where id = $1", [conFecha.productoId]);
      // Fase 5: una preventa ya no puede quedar sin fecha (chk_productos_preventa_fecha).
      // El legado se simula con el producto ya de contado: B6 solo mira el renglón.
      await c.query(
        `update public.productos
            set es_preventa = false, anticipo_pct = null, anticipo_minimo_monto = null, fecha_estimada_llegada = null
          where id = $1`,
        [sinFecha.productoId],
      );
      // Spec §10 caso 29: con la fecha estimada ya vencida, la llegada prometida es la fecha de compra.
      await c.query("update public.productos set fecha_estimada_llegada = '2026-01-15' where id = $1", [vencida.productoId]);
      // Desde 3b crear_pedido llena estas dos columnas al crear; aquí se simula el legado.
      await legado(
        c,
        "update public.pedido_items set llegada_prometida = null, anticipo_minimo = null where pedido_id = any ($1::uuid[])",
        [[conFecha.id, sinFecha.id, vencida.id]],
      );
      await legado(c, "update public.pedidos set preventa_lista_en = '2026-11-25 10:00-06' where id = $1", [conFecha.id]);
      const r = await rellenar(c, [conFecha.id, sinFecha.id, vencida.id]);
      expect(r.b6_renglones).toBe(3);
      const { rows } = await c.query(
        `select pi.pedido_id, pi.llegada_prometida::text as prometida,
                public._fin_de_mes((pe.creado_en at time zone 'America/Mexico_City')::date + 60)::text as respaldo,
                (pe.creado_en at time zone 'America/Mexico_City')::date::text as compra,
                pi.anticipo_minimo = pi.anticipo_monto as minimo,
                pi.llegada_registrada_en = pe.preventa_lista_en as registrada
           from public.pedido_items pi join public.pedidos pe on pe.id = pi.pedido_id
          where pi.pedido_id = any ($1::uuid[])`,
        [[conFecha.id, sinFecha.id, vencida.id]],
      );
      const por = Object.fromEntries(rows.map((f) => [f.pedido_id, f]));
      expect(por[conFecha.id]).toMatchObject({ prometida: "2027-03-31", minimo: true, registrada: true });
      expect(por[sinFecha.id].prometida).toBe(por[sinFecha.id].respaldo);
      expect(por[sinFecha.id].registrada).toBeNull();
      expect(por[vencida.id].prometida, "fecha vencida → la de compra").toBe(por[vencida.id].compra);
    });
  });

  it("B7 y B8: el pago inicial de una preventa es 'anticipo'; un pago de $0 pendiente se aprueba", async () => {
    const preventaNueva = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    const cero = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      await legado(c, "update public.pagos set concepto = 'completo' where id = $1", [preventaNueva.pagoId]);
      await legado(c, "update public.pagos set monto = 0 where id = $1", [cero.pagoId]);
      const r = await rellenar(c, [preventaNueva.id, cero.id]);
      expect(r).toMatchObject({ b7_anticipos: 1, b8_pagos_cero: 1 });
      const { rows } = await c.query(
        `select (select concepto from public.pagos where id = $1) as concepto,
                (select estado from public.pagos where id = $2) as pago_cero,
                (select estado from public.pedidos where id = $3) as pedido_cero`,
        [preventaNueva.pagoId, cero.pagoId, cero.id],
      );
      expect(rows[0]).toEqual({ concepto: "anticipo", pago_cero: "aprobado", pedido_cero: "pagado" });
    });
  });

  it("B10: el saldo de una preventa vencida antes de 0036 tiene su compensación; correr otra vez no cambia nada", async () => {
    await enTransaccion(async (c) => {
      const [{ r: pagado }] = (
        await c.query("select coalesce(sum(monto), 0)::numeric as r from public.pagos where pedido_id = $1 and estado = 'aprobado'", [
          pvCuenta.id,
        ])
      ).rows;
      await legado(
        c,
        `update public.pedidos set estado = 'cancelado', credito_devuelto = true,
                cancelado_origen = 'preventa_vencida', cancelado_en = now() - interval '30 days' where id = $1`,
        [pvCuenta.id],
      );
      await legado(
        c,
        `insert into public.saldos_a_favor (cliente_id, monto, origen, pedido_origen_id)
         values ($1, $2, 'anticipo_no_liquidado', $3)`,
        [u.clienteId, pagado, pvCuenta.id],
      );
      const r1 = await rellenar(c, [pvCuenta.id]);
      expect(r1.b10_compensaciones).toBe(1);
      const { rows } = await c.query(
        `select k.causa, k.estado, k.elegido_por, k.nota, k.sin_caducidad, k.monto_de_pago::text, k.monto_de_saldo::text,
                s.expira_en is null as nunca
           from public.compensaciones k join public.saldos_a_favor s on s.id = k.saldo_id where k.pedido_id = $1`,
        [pvCuenta.id],
      );
      expect(rows).toEqual([
        {
          causa: "no_liquidado",
          estado: "credito_emitido",
          elegido_por: "sistema",
          nota: "legado",
          sin_caducidad: true,
          monto_de_pago: Number(pagado).toFixed(2),
          monto_de_saldo: "0.00",
          nunca: true,
        },
      ]);

      const r2 = await rellenar(c, [pvCuenta.id]);
      const numeros = Object.entries(r2).filter(([, v]) => typeof v === "number");
      expect(numeros.every(([, v]) => v === 0), JSON.stringify(r2)).toBe(true);
    });
  });

  it("B12: entregado_en sale del paso a entregado en la bitácora; sin bitácora, la fecha del pedido", async () => {
    const conFila = await crearPedidoPrueba();
    const sinFila = await crearPedidoPrueba();
    await enTransaccion(async (c) => {
      await legado(c, "update public.pedidos set estado = 'entregado' where id = any ($1::uuid[])", [[conFila.id, sinFila.id]]);
      await bitacora(c, conFila.id, "entregado", "2026-11-10 12:00-06");
      const r = await rellenar(c, [conFila.id, sinFila.id]);
      expect(r).toMatchObject({ b12_entregado: 1, b12_sin_bitacora: 1 });
      const { rows } = await c.query(
        "select id, entregado_en, entregado_en = creado_en as del_pedido from public.pedidos where id = any ($1::uuid[])",
        [[conFila.id, sinFila.id]],
      );
      const por = Object.fromEntries(rows.map((f) => [f.id, f]));
      expect(new Date(por[conFila.id].entregado_en).toISOString()).toBe("2026-11-10T18:00:00.000Z");
      expect(por[sinFila.id].del_pedido).toBe(true);
    });
  });

  it("el informe trae versión, relleno, cron, descuadres y un md5 por función de public", async () => {
    const filas = await consultaPg<{ orden: number; chequeo: string; valor: string | null }>(
      "select * from public._informe_0036('{\"b11_saldos\": 0}'::jsonb)",
    );
    const por = Object.fromEntries(filas.map((f) => [f.chequeo, f.valor]));
    expect(por.version_esquema).toBe("36");
    expect(por.relleno).toBe('{"b11_saldos": 0}');
    expect(por.cron_jobs).toContain("liberar-reservas-saskesita");
    expect(por["descuadre_reservas (I4)"]).toMatch(/^\d+/);
    expect(por["md5 _relleno_0036(p_pedidos uuid[])"]).toMatch(/^[0-9a-f]{32}$/);
    expect(por["md5 crear_pedido(payload jsonb)"]).toMatch(/^[0-9a-f]{32}$/);
    expect(Object.keys(por).some((k) => k.startsWith("md5 gtrgm_")), "sin funciones de extensiones").toBe(false);
    const ordenes = filas.map((f) => f.orden);
    expect([...ordenes].sort((a, b) => a - b)).toEqual(ordenes);
  });
});

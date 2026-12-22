/**
 * Fase 3f · programar_recordatorios() (§3.7, A.1.1, A.3, A.5).
 * Todo corre en una transacción que se deshace (enciende la tienda solo ahí).
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  avisosSql,
  conectar,
  fijarActivo,
  insertarAviso,
  type PedidoSql,
  sembrarPedido,
} from "../helpers/avisos-sql";

const hay = credencialesPresentes();
let c: Client;
const en = (horas: number) => new Date(Date.now() + horas * 3600e3).toISOString();

beforeAll(async () => {
  if (hay) c = await conectar();
});
afterAll(async () => {
  await c?.end();
});
beforeEach(async () => {
  if (!hay) return;
  await c.query("begin");
  await fijarActivo(c, true);
});
afterEach(async () => {
  if (hay) await c.query("rollback");
});

async function programar(): Promise<number> {
  const { rows } = await c.query<{ n: number }>("select public.programar_recordatorios() as n");
  return rows[0].n;
}
const tipos = async (pedidoId: string) => (await avisosSql(c, pedidoId)).map((a) => a.tipo);

describe.skipIf(!hay)("programar_recordatorios", () => {
  it("con la tienda apagada no hace nada; al encenderla se pone al día (§12 catch-up)", async () => {
    await fijarActivo(c, false);
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    expect(await programar()).toBe(0);
    expect(await avisosSql(c, p.id)).toHaveLength(0);
    await fijarActivo(c, true);
    await programar();
    expect(await tipos(p.id)).toEqual(["recordatorio_pago"]);
  });

  it("recordatorio del pago inicial 24 h antes, una sola vez", async () => {
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    const lejos = await sembrarPedido(c, { pagos: [{ venceEn: en(30) }] });
    await programar();
    const [a] = await avisosSql(c, p.id);
    expect(a.tipo).toBe("recordatorio_pago");
    expect(a.clave_idem).toMatch(new RegExp(`^rec:${p.pagoIds[0]}:\\d+$`));
    expect(a.datos).toEqual({ pago_id: p.pagoIds[0] });
    expect(await avisosSql(c, lejos.id)).toHaveLength(0);
    await programar();
    expect(await avisosSql(c, p.id)).toHaveLength(1);
    const pg = await c.query("select recordatorio_en from public.pagos where id = $1", [p.pagoIds[0]]);
    expect(pg.rows[0].recordatorio_en).not.toBeNull();
  });

  it("con un comprobante en revisión no recuerda", async () => {
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    await c.query(
      `insert into public.comprobantes (pago_id, archivo_url)
       values ($1::uuid, 'pedidos/' || $2::text || '/' || $1::text || '/' || gen_random_uuid() || '.png')`,
      [p.pagoIds[0], p.id],
    );
    await programar();
    expect(await tipos(p.id)).not.toContain("recordatorio_pago");
  });

  it("si se extiende el plazo, vuelve a recordar con la clave nueva", async () => {
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    await programar();
    await c.query("update public.pagos set vence_en = now() + interval '22 hours' where id = $1", [p.pagoIds[0]]);
    await c.query("update public.pagos set recordatorio_en = now() - interval '3 hours' where id = $1", [p.pagoIds[0]]);
    await programar();
    const recs = (await avisosSql(c, p.id)).filter((a) => a.tipo === "recordatorio_pago");
    expect(new Set(recs.map((r) => r.clave_idem)).size).toBe(2);
  });

  it("saldo de preventa: 48 h antes y al empezar la gracia", async () => {
    const preventa = {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
    };
    const liquidar = await sembrarPedido(c, {
      ...preventa,
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", monto: 250, venceEn: en(40) },
      ],
    });
    const gracia = await sembrarPedido(c, {
      ...preventa,
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", monto: 250, venceEn: en(-1) },
      ],
    });
    await programar();
    expect(await tipos(liquidar.id)).toEqual(["recordatorio_liquidar"]);
    const [g] = await avisosSql(c, gracia.id);
    expect(g.tipo).toBe("gracia_liquidar");
    expect(g.clave_idem).toBe(`gracia:${gracia.pagoIds[1]}`);
    const dias = (g.caduca_en.getTime() - Date.now()) / 86400e3;
    expect(dias).toBeGreaterThan(2.9);
    expect(dias).toBeLessThan(3.1);
  });

  it("el saldo de un pedido que ya no está en preventa no recuerda ni da gracia (n.º 18 de 3d)", async () => {
    const aparte = { estado: "cancelado", renglones: [{ preventa: true }] };
    const anticipo = { concepto: "anticipo", estado: "aprobado", monto: 250 };
    const liquidar = await sembrarPedido(c, {
      ...aparte,
      pagos: [anticipo, { concepto: "saldo", monto: 250, venceEn: en(40) }],
    });
    const gracia = await sembrarPedido(c, {
      ...aparte,
      pagos: [anticipo, { concepto: "saldo", monto: 250, venceEn: en(-1) }],
    });
    await programar();
    expect(await avisosSql(c, liquidar.id)).toHaveLength(0);
    expect(await avisosSql(c, gracia.id)).toHaveLength(0);
  });

  it("recuerda la elección a los 7 y a los 21 días del ofrecimiento", async () => {
    const p = await sembrarPedido(c, { estado: "cancelado", pagos: [{ estado: "aprobado" }] });
    const { rows } = await c.query<{ id: string }>(
      `select public._crear_compensacion($1, 'cancelacion_con_pago', array['reembolso','credito'], 100, 0) as id`,
      [p.id],
    );
    const comp = rows[0].id;
    await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "compensacion_ofrecida",
      clave: `comp_of:${comp}`,
      datos: { compensacion_id: comp },
      enviadoEn: en(-8 * 24),
      creadoEn: en(-8 * 24),
    });
    await programar();
    let claves = (await avisosSql(c, p.id)).map((a) => a.clave_idem);
    expect(claves).toContain(`comp_rec:${comp}:7`);
    await c.query("update public.avisos set creado_en = now() - interval '22 days' where clave_idem = $1", [
      `comp_of:${comp}`,
    ]);
    await programar();
    claves = (await avisosSql(c, p.id)).map((a) => a.clave_idem);
    expect(claves).toContain(`comp_rec:${comp}:21`);
  });

  it("la propuesta por retraso sale sola a los 3 días hábiles", async () => {
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [{ concepto: "anticipo", estado: "aprobado", monto: 250 }],
    });
    const { rows } = await c.query<{ id: string }>(
      `select public._crear_compensacion($1, 'retraso', array['reembolso','credito','esperar'], 100, 0,
                                         null, null, 'propuesta') as id`,
      [p.id],
    );
    const comp = rows[0].id;
    await c.query("update public.compensaciones set propuesta_en = now() - interval '10 days' where id = $1", [comp]);
    await programar();
    const est = await c.query("select estado from public.compensaciones where id = $1", [comp]);
    expect(est.rows[0].estado).toBe("esperando_eleccion");
    expect((await avisosSql(c, p.id)).map((a) => a.clave_idem)).toContain(`comp_of:${comp}`);
  });

  it("mixto con la preventa atrasada: una sola pregunta con el costo del envío extra", async () => {
    const ayer = new Date(Date.now() - 2 * 86400e3).toISOString().slice(0, 10);
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      paqueteria: "estafeta",
      renglones: [{}, { preventa: true, llegadaPrometida: ayer }],
      pagos: [{ concepto: "anticipo", estado: "aprobado", monto: 750 }],
    });
    const tarifa = await c.query<{ t: string }>("select public._tarifa_envio('estafeta', 1)::text as t");
    await programar();
    await programar();
    const avisos = (await avisosSql(c, p.id)).filter((a) => a.tipo === "mixto_atrasado");
    expect(avisos).toHaveLength(1);
    expect(avisos[0].clave_idem).toBe(`mixto:${p.id}`);
    expect(Number(avisos[0].datos.costo_envio_extra)).toBe(Number(tarifa.rows[0].t));
  });

  it("mixto con envio_extra_lo_paga_clienta = false: costo 0", async () => {
    await c.query(
      `update public.configuracion set valor = jsonb_set(valor, '{envio_extra_lo_paga_clienta}', 'false')
        where clave = 'plazos'`,
    );
    const ayer = new Date(Date.now() - 2 * 86400e3).toISOString().slice(0, 10);
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{}, { preventa: true, llegadaPrometida: ayer }],
      pagos: [{ concepto: "anticipo", estado: "aprobado", monto: 750 }],
    });
    await programar();
    const [a] = (await avisosSql(c, p.id)).filter((x) => x.tipo === "mixto_atrasado");
    expect(Number(a.datos.costo_envio_extra)).toBe(0);
  });

  it("saldo a favor por vencer: 30 días antes, una vez; el que no caduca no avisa", async () => {
    const cl = await c.query<{ id: string }>(
      "insert into public.clientes (email, nombre) values ($1, 'QA') returning id",
      [`${MARCA}-saldo@saskesita.test`],
    );
    const nuevo = async (expira: string | null) => {
      const s = await c.query<{ id: string }>(
        "insert into public.saldos_a_favor (cliente_id, monto, origen) values ($1, 150, 'otro') returning id",
        [cl.rows[0].id],
      );
      await c.query("update public.saldos_a_favor set expira_en = $2::date where id = $1", [s.rows[0].id, expira]);
      return s.rows[0].id;
    };
    const hoy = new Date();
    const dia = (d: number) => new Date(hoy.getTime() + d * 86400e3).toISOString().slice(0, 10);
    const pronto = await nuevo(dia(20));
    const lejos = await nuevo(dia(40));
    const nunca = await nuevo(null);
    await programar();
    await programar();
    const { rows } = await c.query(
      "select clave_idem, para, datos from public.avisos where clave_idem = any($1)",
      [[`saldo_vence:${pronto}`, `saldo_vence:${lejos}`, `saldo_vence:${nunca}`]],
    );
    expect(rows.map((r) => r.clave_idem)).toEqual([`saldo_vence:${pronto}`]);
    expect(rows[0].datos.saldo_id).toBe(pronto);
  });
});

/**
 * 0047 T6 (V6, A/H3, D6): la premisa no deja salir «súbelo» ni «ahora puedes subir» a quien ya
 * no puede subir otro comprobante (3 rondas rechazadas u 8 comprobantes).
 */
describe.skipIf(!hay)("premisa del pago sin intentos (0047, V6)", () => {
  /**
   * Rechaza `rondas` rondas del pago a mano (insert + update, como
   * pedido-confiable-comprobantes.test.ts) y regresa el pedido al estado de espera, como
   * rechazar_revision (0036 G1).
   */
  async function rechazarRondas(
    p: PedidoSql,
    rondas: number,
    o: { pagoId?: string; regresaA?: string } = {},
  ): Promise<string> {
    const pago = o.pagoId ?? p.pagoIds[0];
    for (let r = 0; r < rondas; r++) {
      await c.query(
        `insert into public.comprobantes (pago_id, archivo_url)
         values ($1::uuid, 'pedidos/' || $2::text || '/' || $1::text || '/' || gen_random_uuid() || '.png')`,
        [pago, p.id],
      );
      await c.query(
        `update public.comprobantes set estado_revision = 'rechazado', motivo_rechazo = 'No se lee el monto',
                tipo_rechazo = 'otro', revisado_en = now()
          where pago_id = $1 and estado_revision = 'en_revision'`,
        [pago],
      );
    }
    await c.query("select set_config('saskesita.aviso_especifico', 'on', true)");
    await c.query("update public.pedidos set estado = $2::public.estado_pedido where id = $1", [
      p.id,
      o.regresaA ?? "pendiente_pago",
    ]);
    await c.query("select set_config('saskesita.aviso_especifico', 'off', true)");
    return pago;
  }
  const premisa = async (avisoId: string | number): Promise<boolean> =>
    (
      await c.query<{ ok: boolean }>("select public._premisa_aviso(a) as ok from public.avisos a where a.id = $1", [
        avisoId,
      ])
    ).rows[0].ok;
  const recordatorio = async (pedidoId: string) => {
    const a = (await avisosSql(c, pedidoId)).find((x) => x.tipo === "recordatorio_pago");
    expect(a, "programar_recordatorios encoló el recordatorio").toBeDefined();
    return a!;
  };
  const extendido = (p: PedidoSql, pago: string, datos: Record<string, unknown> = {}) =>
    insertarAviso(c, {
      pedidoId: p.id,
      tipo: "plazo_extendido",
      datos: { pago_id: pago, vence_en: en(48), ...datos },
    });

  it("3 rondas rechazadas y plazo en 20 h: el recordatorio normal se encola pero no sale", async () => {
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    await rechazarRondas(p, 3);
    await programar();
    const a = await recordatorio(p.id);
    expect(a.datos).toEqual({ pago_id: p.pagoIds[0] });
    expect(await premisa(a.id)).toBe(false);
  });

  it("el recordatorio «escríbenos» (sin_subida) con la misma clave sí sale; con la marca, no", async () => {
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    const pago = await rechazarRondas(p, 3);
    await programar();
    const a = await recordatorio(p.id);
    await c.query(`update public.avisos set datos = datos || '{"sin_subida": true}'::jsonb where id = $1`, [a.id]);
    expect(await premisa(a.id)).toBe(true);
    // «Me escribió a tiempo» (D3/D6): con la marca no sale recordatorio.
    await c.query("update public.pagos set clienta_escribio_en = now() - interval '1 hour' where id = $1", [pago]);
    expect(await premisa(a.id)).toBe(false);
  });

  it("plazo_extendido: sin intentos no sale; con intentos sí", async () => {
    const sin = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    const con = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    const pagoSin = await rechazarRondas(sin, 3);
    const pagoCon = await rechazarRondas(con, 2);
    expect(await premisa(await extendido(sin, pagoSin))).toBe(false);
    expect(await premisa(await extendido(con, pagoCon))).toBe(true);
  });

  it("plazo_extendido con plazo_nuevo (saldo de preventa, B5 T7) sí sale aunque haya 3 rechazos", async () => {
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", monto: 250, venceEn: en(40) },
      ],
    });
    const saldo = await rechazarRondas(p, 3, { pagoId: p.pagoIds[1], regresaA: "preventa_anticipo" });
    expect(await premisa(await extendido(p, saldo))).toBe(false);
    expect(await premisa(await extendido(p, saldo, { plazo_nuevo: true }))).toBe(true);
  });

  it("regresión: sin rechazos salen el recordatorio normal y plazo_extendido; «escríbenos» no", async () => {
    const p = await sembrarPedido(c, { pagos: [{ venceEn: en(20) }] });
    await programar();
    const a = await recordatorio(p.id);
    expect(await premisa(a.id)).toBe(true);
    expect(await premisa(await extendido(p, p.pagoIds[0]))).toBe(true);
    // Un «escríbenos» a quien aún puede subir diría algo falso.
    await c.query(`update public.avisos set datos = datos || '{"sin_subida": true}'::jsonb where id = $1`, [a.id]);
    expect(await premisa(a.id)).toBe(false);
  });
});

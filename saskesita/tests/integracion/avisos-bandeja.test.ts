/**
 * Fase 3f · bandeja de avisos (§3.5, §7): tomar con arriendo de 10 min y SKIP
 * LOCKED, descartar lo caducado o con la premisa rota, congelar `render` en el
 * primer intento, reintentos con espera exponencial, descarte al 8.º intento
 * (revoca el token) y `preventa_llego` que fija el plazo del saldo al enviarse.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";
import {
  avisosSql,
  conectar,
  fijarConfig,
  insertarAviso,
  sembrarPedido,
} from "../helpers/avisos-sql";

const hay = credencialesPresentes();
let c: Client;

beforeAll(async () => {
  if (hay) c = await conectar();
});
afterAll(async () => {
  await c?.end();
});

/** Lo que estas pruebas leen del `render` congelado (la forma completa está en el mapa §3.5). */
interface Render {
  para: string[];
  pedido: { numero: string };
  pago: { vence_en: string };
  datos: { agrupados: string[] };
  compensaciones: { causa: string }[];
  preventa: { adelantado: number; saldo: number; minimo: number; a_devolver: number };
}

async function tomar(limite: number, pedidoId: string) {
  const { rows } = await c.query("select * from public.tomar_avisos($1, $2)", [limite, pedidoId]);
  return rows as { id: string; tipo: string; render: Render; intentos: number }[];
}

async function compensacion(pedidoId: string, causa: string, monto: number): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado)
     values ($1, $2, array['reembolso','credito'], $3, 'esperando_eleccion') returning id`,
    [pedidoId, causa, monto],
  );
  return rows[0].id;
}

describe.skipIf(!hay)("bandeja · dentro de una transacción", () => {
  beforeEach(async () => {
    await c.query("begin");
    await fijarConfig(c, "avisos", "pausado", false);
  });
  afterEach(async () => {
    await c.query("rollback");
  });

  it("toma, congela render (sin dirección) y respeta el arriendo de 10 min", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const id = await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    const [a] = await tomar(20, p.id);
    expect(Number(a.id)).toBe(id);
    expect(a.intentos).toBe(1);
    expect(a.render.para).toEqual([p.email]);
    expect(a.render.pedido.numero).toBe(p.numero);
    expect(JSON.stringify(a.render)).not.toContain("Calle Secreta");
    // Arriendo: no se vuelve a tomar enseguida.
    expect(await tomar(20, p.id)).toHaveLength(0);
    // Vencido el arriendo, se toma otra vez y el render NO cambia.
    await c.query("update public.pedidos set total = 999 where id = $1", [p.id]);
    await c.query(
      "update public.avisos set tomado_en = now() - interval '11 minutes' where id = $1",
      [id],
    );
    const [b] = await tomar(20, p.id);
    expect(b.render).toEqual(a.render);
    expect(b.intentos).toBe(2);
  });

  it("correo_corregido va al correo ANTERIOR, leído de la bitácora (3c)", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const anterior = `viejo-${p.email}`;
    const au = await c.query<{ id: string }>(
      `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
       values ('pedidos', $1, 'CORREGIR_CORREO', jsonb_build_object('email', $2::text),
               jsonb_build_object('email', $3::text, 'motivo', 'QA')) returning id`,
      [p.id, anterior, p.email],
    );
    await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "correo_corregido",
      datos: { auditoria_id: Number(au.rows[0].id) },
    });
    const [a] = await tomar(20, p.id);
    expect(a.render.para).toEqual([anterior]);
  });

  it("descarta lo caducado", async () => {
    const p = await sembrarPedido(c);
    await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "recordatorio_pago",
      caducaEn: new Date(Date.now() - 60e3).toISOString(),
    });
    expect(await tomar(20, p.id)).toHaveLength(0);
    const [a] = await avisosSql(c, p.id);
    expect(a.ultimo_error).toBe("caducado");
    expect(a.descartado_en).not.toBeNull();
  });

  it("descarta con la premisa rota: recordatorio de un pago ya aprobado", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const vence = await c.query<{ e: string }>(
      "select extract(epoch from vence_en)::bigint::text as e from public.pagos where id = $1",
      [p.pagoIds[0]],
    );
    await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "recordatorio_pago",
      datos: { pago_id: p.pagoIds[0] },
      clave: `rec:${p.pagoIds[0]}:${vence.rows[0].e}`,
    });
    expect(await tomar(20, p.id)).toHaveLength(0);
    expect((await avisosSql(c, p.id))[0].ultimo_error).toBe("premisa");
  });

  it("descarta los avisos que no son de cancelación si el pedido se canceló", async () => {
    const p = await sembrarPedido(c, { estado: "cancelado" });
    await insertarAviso(c, { pedidoId: p.id, tipo: "preparando" });
    await insertarAviso(c, { pedidoId: p.id, tipo: "cancelado" });
    const tomados = await tomar(20, p.id);
    expect(tomados.map((t) => t.tipo)).toEqual(["cancelado"]);
  });

  it("con avisos.pausado = true no toma nada", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    await fijarConfig(c, "avisos", "pausado", true);
    expect(await tomar(20, p.id)).toHaveLength(0);
    expect((await avisosSql(c, p.id))[0].descartado_en).toBeNull();
  });

  it("marcar ok fija enviado_en; error reprograma con 5 min × 2^intentos", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const id = await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    await tomar(20, p.id); // intentos = 1
    await c.query("select public.marcar_aviso($1, 'error', 'http_500')", [id]);
    let [a] = await avisosSql(c, p.id);
    expect(a.tomado_en).toBeNull();
    expect(a.ultimo_error).toBe("http_500");
    const espera = (a.enviar_desde.getTime() - Date.now()) / 60e3;
    expect(espera).toBeGreaterThan(9); // 5 × 2^1 = 10 min
    expect(espera).toBeLessThan(11);
    await c.query("select public.marcar_aviso($1, 'ok')", [id]);
    [a] = await avisosSql(c, p.id);
    expect(a.enviado_en).not.toBeNull();
    // Un segundo «ok» no cambia nada.
    await c.query("select public.marcar_aviso($1, 'ok')", [id]);
  });

  it("al 8.º intento fallido lo descarta y revoca su token", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const id = await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    await c.query("update public.avisos set intentos = 8 where id = $1", [id]);
    await c.query(
      `insert into public.pedido_accesos (pedido_id, token_hash, aviso_id, origen, expira_en)
       values ($1, extensions.gen_random_bytes(32), $2, 'correo', now() + interval '30 days')`,
      [p.id, id],
    );
    await c.query("select public.marcar_aviso($1, 'error', 'http_500')", [id]);
    const [a] = await avisosSql(c, p.id);
    expect(a.descartado_en).not.toBeNull();
    const acc = await c.query("select revocado_en from public.pedido_accesos where aviso_id = $1", [id]);
    expect(acc.rows[0].revocado_en).not.toBeNull();
  });

  it("marcar con un resultado desconocido → RESULTADO_INVALIDO", async () => {
    await expect(c.query("select public.marcar_aviso(1, 'quizas')")).rejects.toThrow(
      /RESULTADO_INVALIDO/,
    );
  });

  it("preventa_llego enviado fija el vence_en del saldo con la fecha del correo", async () => {
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "pendiente", monto: 250, venceEn: null },
      ],
    });
    const saldo = p.pagoIds[1];
    const id = await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "preventa_llego",
      datos: { pago_id: saldo },
    });
    const [a] = await tomar(20, p.id);
    const prometido = a.render.pago.vence_en as string;
    expect(prometido).toBeTruthy();
    await c.query("select public.marcar_aviso($1, 'ok')", [id]);
    const pg = await c.query("select vence_en from public.pagos where id = $1", [saldo]);
    expect(new Date(pg.rows[0].vence_en).toISOString()).toBe(new Date(prometido).toISOString());
  });

  it("preventa_llego que sale tarde (reintentos) nunca da menos de 7 días desde el envío", async () => {
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "pendiente", monto: 250, venceEn: null },
      ],
    });
    const saldo = p.pagoIds[1];
    const id = await insertarAviso(c, { pedidoId: p.id, tipo: "preventa_llego", datos: { pago_id: saldo } });
    await tomar(20, p.id);
    // Simula un render congelado días antes del envío que por fin salió.
    await c.query(
      `update public.avisos set render = jsonb_set(render, '{pago,vence_en}', to_jsonb(now() + interval '2 days'))
        where id = $1`,
      [id],
    );
    await c.query("select public.marcar_aviso($1, 'ok')", [id]);
    const { rows } = await c.query<{ ok: boolean }>(
      `select vence_en = public._fin_de_dia(now() + make_interval(days => public._plazo('liquidar_dias')::int)) as ok
         from public.pagos where id = $1`,
      [saldo],
    );
    expect(rows[0].ok).toBe(true);
  });

  // H6 · «Ya le avisé» encola llego:<pago>:wa<epoch> aunque llego:<pago> siga en cola.
  it("dos preventa_llego del mismo pago: solo sale el primero; si rebotó, sale el segundo", async () => {
    const p = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "pendiente", monto: 250, venceEn: null },
      ],
    });
    const saldo = p.pagoIds[1];
    const datos = { pago_id: saldo };
    const a1 = await insertarAviso(c, { pedidoId: p.id, tipo: "preventa_llego", datos, clave: `llego:${saldo}` });
    const a2 = await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "preventa_llego",
      datos,
      clave: `llego:${saldo}:wa1`,
    });
    const tomados = await tomar(20, p.id);
    expect(tomados.map((t) => Number(t.id))).toEqual([a1]);
    const [, dos] = await avisosSql(c, p.id);
    expect(dos.ultimo_error).toBe("premisa");

    // Con el primero rebotado (enviado pero el correo volvió), el recorrido de 3d sí sale.
    const p2 = await sembrarPedido(c, {
      estado: "preventa_anticipo",
      renglones: [{ preventa: true }],
      pagos: [
        { concepto: "anticipo", estado: "aprobado", monto: 250 },
        { concepto: "saldo", estado: "pendiente", monto: 250, venceEn: null },
      ],
    });
    const s2 = p2.pagoIds[1];
    const b1 = await insertarAviso(c, {
      pedidoId: p2.id,
      tipo: "preventa_llego",
      datos: { pago_id: s2 },
      clave: `llego:${s2}`,
      enviadoEn: new Date().toISOString(),
    });
    await c.query("update public.avisos set rebotado_en = now() where id = $1", [b1]);
    const b2 = await insertarAviso(c, {
      pedidoId: p2.id,
      tipo: "preventa_llego",
      datos: { pago_id: s2 },
      clave: `llego:${s2}:r1`,
    });
    expect((await tomar(20, p2.id)).map((t) => Number(t.id))).toEqual([b2]);
    expect(a2).toBeGreaterThan(a1);
  });

  // H7 · tras la reversa de la pena el pedido vuelve a preventa_anticipo.
  it("preventa_vencida y preventa_vencida_envio pendientes no salen con el pedido ya en preventa_anticipo", async () => {
    const reabierto = await sembrarPedido(c, { estado: "preventa_anticipo", renglones: [{ preventa: true }] });
    await insertarAviso(c, { pedidoId: reabierto.id, tipo: "preventa_vencida" });
    await insertarAviso(c, { pedidoId: reabierto.id, tipo: "preventa_vencida_envio" });
    expect(await tomar(20, reabierto.id)).toHaveLength(0);
    expect((await avisosSql(c, reabierto.id)).map((a) => a.ultimo_error)).toEqual(["premisa", "premisa"]);

    // Control: la preventa vencida con el pedido cancelado sí sale (H16).
    const vencido = await sembrarPedido(c, { estado: "cancelado" });
    await insertarAviso(c, { pedidoId: vencido.id, tipo: "preventa_vencida" });
    expect((await tomar(20, vencido.id)).map((t) => t.tipo)).toEqual(["preventa_vencida"]);
  });

  // H8 · registrar_acceso_aviso (3c) solo valida el hash en el primer registro.
  it("un aviso cuyo acceso propio ya se revocó (rotación o corrección de correo) no sale", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const id = await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    await c.query(
      `insert into public.pedido_accesos (pedido_id, token_hash, aviso_id, origen, expira_en)
       values ($1, extensions.gen_random_bytes(32), $2, 'correo', now() + interval '30 days')`,
      [p.id, id],
    );
    // Sin revocar: sale (el reintento reutiliza el mismo acceso).
    expect(await tomar(20, p.id)).toHaveLength(1);
    await c.query("update public.avisos set tomado_en = null where id = $1", [id]);
    await c.query("update public.pedido_accesos set revocado_en = now() where aviso_id = $1", [id]);
    expect(await tomar(20, p.id)).toHaveLength(0);
    expect((await avisosSql(c, p.id))[0].ultimo_error).toBe("premisa");
  });

  it("registrar_acceso_aviso con un hash de 16 bytes → SIN_ACCESO; con 32, ok", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    const id = await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    const corto = await c.query("select public.registrar_acceso_aviso($1, $2) as r", [id, Buffer.alloc(16, 1)]);
    expect(corto.rows[0].r).toMatchObject({ ok: false, error: "SIN_ACCESO" });
    const largo = await c.query("select public.registrar_acceso_aviso($1, $2) as r", [id, Buffer.alloc(32, 2)]);
    expect(largo.rows[0].r).toMatchObject({ ok: true, nuevo: true });
  });

  // H11 · con lo de existencia ya enviado, «cancelaste tu compra» y la oferta del envío que no se prestó
  // nacen en la misma transacción: la clienta recibe UN correo con las dos compensaciones.
  it("funde compensacion_ofrecida (envio_no_prestado) en cancelaste_tu_compra, con las dos compensaciones", async () => {
    const p = await sembrarPedido(c, { estado: "enviado", pagos: [{ estado: "aprobado" }] });
    const rev = await compensacion(p.id, "revocacion", 300);
    const env = await compensacion(p.id, "envio_no_prestado", 100);
    const oferta = await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "compensacion_ofrecida",
      datos: { compensacion_id: env },
    });
    await insertarAviso(c, { pedidoId: p.id, tipo: "cancelaste_tu_compra", datos: { compensacion_id: rev } });
    const tomados = await tomar(20, p.id);
    expect(tomados.map((t) => t.tipo)).toEqual(["cancelaste_tu_compra"]);
    const causas = tomados[0].render.compensaciones.map((x) => x.causa).sort();
    expect(causas).toEqual(["envio_no_prestado", "revocacion"]);
    const fila = (await avisosSql(c, p.id)).find((a) => Number(a.id) === oferta)!;
    expect(fila.ultimo_error).toBe("premisa");
  });

  it("la oferta del envío no prestado sale sola si no hay un cancelaste_tu_compra de la misma transacción", async () => {
    const p = await sembrarPedido(c, { estado: "enviado", pagos: [{ estado: "aprobado" }] });
    const env = await compensacion(p.id, "envio_no_prestado", 100);
    await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "compensacion_ofrecida",
      datos: { compensacion_id: env },
    });
    expect((await tomar(20, p.id)).map((t) => t.tipo)).toEqual(["compensacion_ofrecida"]);

    // Un cancelaste_tu_compra de otro momento (otra cancelación) no la suprime ni la absorbe.
    const q = await sembrarPedido(c, { estado: "enviado", pagos: [{ estado: "aprobado" }] });
    const env2 = await compensacion(q.id, "envio_no_prestado", 100);
    await insertarAviso(c, {
      pedidoId: q.id,
      tipo: "compensacion_ofrecida",
      datos: { compensacion_id: env2 },
    });
    await insertarAviso(c, {
      pedidoId: q.id,
      tipo: "cancelaste_tu_compra",
      creadoEn: new Date(Date.now() - 3600e3).toISOString(),
    });
    const otros = await tomar(20, q.id);
    expect(otros.map((t) => t.tipo).sort()).toEqual(["cancelaste_tu_compra", "compensacion_ofrecida"]);
    const cancelaste = otros.find((t) => t.tipo === "cancelaste_tu_compra")!;
    expect(cancelaste.render.compensaciones).toEqual([]);
  });

  // Ronda 1 · _vencer_preventa deja saldo_monto = 0 en lo vencido: lo adelantado es el anticipo, no el precio.
  it("render.preventa.adelantado de un renglón vencido por no liquidar es su anticipo, no el precio", async () => {
    const p = await sembrarPedido(c, {
      estado: "cancelado",
      renglones: [{ preventa: true, precio: 500 }, { preventa: true, precio: 400, saldo: 250 }],
    });
    await c.query(
      `update public.pedido_items
          set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
        where pedido_id = $1 and precio_unitario = 500`,
      [p.id],
    );
    await insertarAviso(c, { pedidoId: p.id, tipo: "preventa_vencida" });
    const [a] = await tomar(20, p.id);
    // 250 (vencido: anticipo) + 150 (activo: 400 − saldo 250); el envío vuelve porque no queda lo de existencia.
    expect(a.render.preventa).toEqual({ adelantado: 400, saldo: 250, minimo: 400, a_devolver: 500 });
  });

  it("agrupa tienda_pedido_nuevo cuando ya salieron 10 en la última hora", async () => {
    const [a, b, d] = [await sembrarPedido(c), await sembrarPedido(c), await sembrarPedido(c)];
    for (let i = 0; i < 10; i++) {
      await insertarAviso(c, {
        pedidoId: a.id,
        tipo: "tienda_pedido_nuevo",
        para: "tienda",
        enviadoEn: new Date().toISOString(),
      });
    }
    const primero = await insertarAviso(c, { pedidoId: a.id, tipo: "tienda_pedido_nuevo", para: "tienda" });
    await insertarAviso(c, { pedidoId: b.id, tipo: "tienda_pedido_nuevo", para: "tienda" });
    await insertarAviso(c, { pedidoId: d.id, tipo: "tienda_pedido_nuevo", para: "tienda" });
    const [t] = await tomar(20, a.id);
    expect(Number(t.id)).toBe(primero);
    expect(t.render.datos.agrupados).toEqual([a.numero, b.numero, d.numero]);
    const otros = [...(await avisosSql(c, b.id)), ...(await avisosSql(c, d.id))];
    expect(otros.every((o) => o.ultimo_error === `agrupado:${primero}`)).toBe(true);
  });
});

describe.skipIf(!hay)("bandeja · por REST con service role", () => {
  const pedidos: string[] = [];
  afterAll(async () => {
    if (pedidos.length)
      await c.query("delete from public.avisos where pedido_id = any($1::uuid[])", [pedidos]);
    await limpiarTodo();
  });

  it("dos trabajadores a la vez nunca toman el mismo aviso", async () => {
    const p = await sembrarPedido(c, { estado: "pagado", pagos: [{ estado: "aprobado" }] });
    pedidos.push(p.id);
    for (let i = 0; i < 30; i++) {
      await insertarAviso(c, { pedidoId: p.id, tipo: "pago_verificado" });
    }
    const pedir = () =>
      admin().rpc("tomar_avisos", { p_limite: 20, p_pedido_id: p.id });
    const [r1, r2] = await Promise.all([pedir(), pedir()]);
    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();
    const ids1 = (r1.data as { id: number }[]).map((a) => a.id);
    const ids2 = (r2.data as { id: number }[]).map((a) => a.id);
    expect(ids1.filter((x) => ids2.includes(x))).toEqual([]);
    expect(new Set([...ids1, ...ids2]).size).toBe(30);
  });
});

/**
 * Parte 6 (0054) · reversa-0054.sql deja la base como estaba antes de la 0054 (diseño 16.11 y 17.8):
 * - las cinco funciones de dinero vuelven a sus cuerpos de la 0048 y la 0049 (md5 de 5.6), con sus permisos;
 * - se van _mensajes_constancia, _constancia_chat y mensajes_para_constancia_panel;
 * - sin devoluciones «chat», se van devoluciones_mensaje_chat_check y mensaje_id y el CHECK de origen_aviso
 *   vuelve a tres valores; con alguna, esas dos cosas se quedan (inofensivo: las funciones de antes no la usan).
 * Ciclo: reversa → H0 dos veces; 0054 → H1 dos veces; reversa → H0. Y con correo o WhatsApp, las cinco dejan lo
 * mismo con la 0054 que sin ella, salvo la fila CANCELAR_POR_CLIENTA (17.8). Corre DENTRO de una transacción que
 * se deshace y redefine funciones, así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0054.test.ts
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sembrarConversacion, sembrarMensaje } from "../helpers/chat";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { datos, entregar, hoyCentro, pagar, pedir, sql, type PedidoPrueba } from "../helpers/compensaciones";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { atrasar, pagoSaldo, preventaVerificada, type PedidoPreventa } from "../helpers/preventas";
import { terminosConL2 } from "../helpers/preventas-bd";
import { sin0054 } from "../helpers/reversas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const A0054 = "supabase/migrations/0054_constancia_chat.sql";
const A0049 = "supabase/migrations/0049_preventas_avisame.sql";
const A0048 = "supabase/migrations/0048_postventa_dinero.sql";
const REVERSA = "supabase/reversa/reversa-0054.sql";

const CINCO = [
  "public.cancelar_pedido_panel(uuid,text,text,jsonb,text)",
  "public.cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)",
  "public.cancelar_por_clienta_panel(uuid,text,timestamptz,boolean,text,uuid[])",
  "public.enviar_existencia_mixto(uuid,text,timestamptz,text)",
  "public.registrar_devolucion_panel(uuid,text,text,timestamptz,uuid[],text)",
];
const NUEVAS = [
  "public._mensajes_constancia(uuid)",
  "public._constancia_chat(uuid,text)",
  "public.mensajes_para_constancia_panel(uuid,integer)",
];
/** md5(prosrc) de las cinco antes de la 0054 (5.6). */
const ANTES = {
  cancelar_pedido_panel: "baf429901d27ce3b5f27eac218d706f9",
  cancelar_por_clienta_panel: "cbefb689d9f067ba25fc30765ca144c5",
  cancelar_solo_preventa_panel: "2948e30383f62915bf4b82fbd408b658",
  enviar_existencia_mixto: "cb0a42208a0d8b71820e4a419511c673",
  registrar_devolucion_panel: "12e485939137b8c44c2493e70060897b",
};
const CHECK_DE_ANTES = "CHECK ((origen_aviso = ANY (ARRAY['mi_pedido'::text, 'correo'::text, 'whatsapp'::text])))";
/** Los cinco cuerpos de hoy, con sus permisos (P6-2): [archivo, primera línea, última línea]. */
const RANGOS: [string, number, number][] = [
  [A0049, 3014, 3354],
  [A0049, 3918, 4069],
  [A0049, 4074, 4128],
  [A0049, 4136, 4169],
  [A0048, 1578, 1681],
];
const lineas = (archivo: string, desde: number, hasta: number) =>
  leerSql(archivo).split("\n").slice(desde - 1, hasta).join("\n");

interface Huella {
  funciones: Record<string, string | null>;
  md5: Record<string, string>;
  check: string | null;
  checkChat: string | null;
  columna: boolean;
}

async function huella(c: Client): Promise<Huella> {
  const f = await c.query<{ firma: string; h: string | null }>(
    `select x as firma,
            (select md5(pg_get_functiondef(p.oid)) || '|' || coalesce(array_to_string(p.proacl, ','), '')
               from pg_proc p where p.oid = to_regprocedure(x)) as h
       from unnest($1::text[]) x`,
    [[...CINCO, ...NUEVAS]],
  );
  const m = await c.query<{ nombre: string; md5: string }>(
    `select p.proname as nombre, md5(p.prosrc) as md5 from pg_proc p
      where p.oid = any (array(select to_regprocedure(x) from unnest($1::text[]) x)) order by 1`,
    [CINCO],
  );
  const d = await c.query<{ check: string | null; check_chat: string | null; columna: boolean }>(
    `select (select pg_get_constraintdef(k.oid) from pg_constraint k
              where k.conrelid = 'public.devoluciones'::regclass and k.conname = 'devoluciones_origen_aviso_check') as check,
            (select pg_get_constraintdef(k.oid) from pg_constraint k
              where k.conrelid = 'public.devoluciones'::regclass and k.conname = 'devoluciones_mensaje_chat_check') as check_chat,
            exists (select 1 from pg_attribute
                     where attrelid = 'public.devoluciones'::regclass and attname = 'mensaje_id' and not attisdropped) as columna`,
  );
  return {
    funciones: Object.fromEntries(f.rows.map((r) => [r.firma, r.h])),
    md5: Object.fromEntries(m.rows.map((r) => [r.nombre, r.md5])),
    check: d.rows[0].check,
    checkChat: d.rows[0].check_chat,
    columna: d.rows[0].columna,
  };
}

async function correr(c: Client, archivo: string): Promise<void> {
  const error = await errorSql(c, sinTransaccion(leerSql(archivo)));
  expect(error, `${archivo}: ${error}`).toBeNull();
}

/** Las devoluciones «chat» que hayan quedado en la base local pasan a WhatsApp, dentro de la transacción. */
async function sinDevolucionesChat(c: Client): Promise<void> {
  await c.query("set local session_replication_role = replica");
  await c.query("update public.devoluciones set origen_aviso = 'whatsapp', mensaje_id = null where origen_aviso = 'chat'");
  await c.query("set local session_replication_role = origin");
}

describe("reversa-0054.sql · texto", () => {
  it("copia literal de los cinco cuerpos de la 0048 y la 0049 con sus permisos; quita lo nuevo y comprueba al final", () => {
    const reversa = leerSql(REVERSA);
    for (const [archivo, desde, hasta] of RANGOS) {
      expect(lineas(archivo, desde, desde)).toMatch(/^create or replace function public\.\w+\($/);
      expect(lineas(archivo, hasta, hasta)).toMatch(/to authenticated;$/);
      expect(reversa).toContain(lineas(archivo, desde, hasta));
    }
    for (const f of [
      "drop function if exists public.mensajes_para_constancia_panel(uuid, integer);",
      "drop function if exists public._constancia_chat(uuid, text);",
      "drop function if exists public._mensajes_constancia(uuid);",
      "drop constraint if exists devoluciones_mensaje_chat_check",
      "drop column if exists mensaje_id",
      "check (origen_aviso in ('mi_pedido', 'correo', 'whatsapp'))",
    ])
      expect(reversa, f).toContain(f);
    for (const [nombre, md5] of Object.entries(ANTES)) expect(reversa, nombre).toContain(`${nombre}=${md5}`);
    expect(reversa).toMatch(/^begin;$/m);
    expect(reversa).toMatch(/^commit;$/m);
  });

  it("la 0054 solo crea o redefine estas ocho funciones", () => {
    expect([...leerSql(A0054).matchAll(/create (or replace )?function public\.(\w+)\(/g)].map((m) => m[2])).toEqual([
      "_mensajes_constancia",
      "_constancia_chat",
      "mensajes_para_constancia_panel",
      "cancelar_pedido_panel",
      "cancelar_solo_preventa_panel",
      "cancelar_por_clienta_panel",
      "enviar_existencia_mixto",
      "registrar_devolucion_panel",
    ]);
  });
});

describe.skipIf(!ACTIVA)("reversa-0054.sql · en la pila (transacción que se deshace)", () => {
  let jefa: UsuarioPrueba;
  /** Tres pedidos de cuenta pagados (el último, entregado) para «los medios de hoy». */
  let porClienta: PedidoPrueba;
  let porPanel: PedidoPrueba;
  let entregado: PedidoPrueba;
  /** Una preventa pagada y llegada, con lo de existencia ya enviado, por cancelar (cancelar_solo_preventa_panel). */
  let conPreventa: PedidoPrueba;
  /** Un mixto atrasado, por enviar lo de existencia (enviar_existencia_mixto). */
  let mixto: PedidoPreventa;
  /** Una devolución «chat» de verdad, registrada con la 0054. */
  let devolucionChat = "";

  beforeAll(async () => {
    await asegurarConfig();
    await terminosConL2(true); // el mixto atrasado de enviar_existencia_mixto, como constancia-chat.test.ts
    jefa = await crearAdmin();
    const pagado = async () => {
      const clienta = await crearUsuario();
      const p = await pedir([{ precio: 500 }], { clienta });
      await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
      await pagar(jefa, p.pagoId);
      return { clienta, p };
    };
    porClienta = (await pagado()).p;
    porPanel = (await pagado()).p;
    entregado = (await pagado()).p;
    await entregar(entregado.id);

    // Como constancia-chat.test.ts: lo de existencia sale aparte, llega la preventa y el saldo se aprueba.
    conPreventa = await pedir([{ precio: 300 }, { precio: 100, preventa: true }], { clienta: await crearUsuario() });
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [conPreventa.id]);
    await pagar(jefa, conPreventa.pagoId);
    await atrasar([conPreventa.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await admin().rpc("pedir_envio_existencia", {
        p_numero: conPreventa.numero,
        p_token: conPreventa.token,
        p_auth_uid: null,
      }),
    );
    await pagar(jefa, cargo.pago_id);
    datos(
      await jefa.sb.rpc("enviar_lo_de_existencia", {
        p_pedido_id: conPreventa.id,
        p_paqueteria: "estafeta",
        p_guia: "GUIA-0054-REV",
      }),
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: conPreventa.id, p_item_ids: [conPreventa.itemIds[1]] }));
    await pagar(jefa, (await pagoSaldo(conPreventa.id))!.id as string);

    mixto = await preventaVerificada(jefa, [{ precio: 300 }, { precio: 1000, preventa: true }], {
      clienta: await crearUsuario(),
    });
    await atrasar([mixto.itemIds[1]], 1);

    const conChat = await pagado();
    await entregar(conChat.p.id);
    const conv = await sembrarConversacion({ clienteId: conChat.clienta.clienteId! });
    const msg = await sembrarMensaje({ conversacionId: conv, autor: "clienta", texto: "Llegó rota" });
    devolucionChat = datos<{ devolucion_id: string }>(
      await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: conChat.p.id,
        p_tipo: "defecto",
        p_origen: `chat:${msg}`,
        p_avisado_en: null as unknown as string,
        p_item_ids: null as unknown as string[],
        p_nota: "Mensaje en la tienda web: «Llegó rota»",
      }),
    ).devolucion_id;
  }, 300_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("reversa → H0 dos veces; 0054 → H1 dos veces; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await sinDevolucionesChat(c);
      const h1 = await huella(c);
      expect(Object.values(h1.funciones).every((h) => h !== null)).toBe(true);
      expect(h1).toMatchObject({ columna: true });
      expect(h1.check).toContain("'chat'::text");
      expect(h1.checkChat).not.toBeNull();

      await correr(c, REVERSA);
      const h0 = await huella(c);
      for (const f of NUEVAS) expect(h0.funciones[f], f).toBeNull();
      for (const f of CINCO) expect(h0.funciones[f], f).not.toBeNull();
      expect(h0).toMatchObject({ md5: ANTES, check: CHECK_DE_ANTES, checkChat: null, columna: false });
      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);

      await correr(c, A0054);
      expect(await huella(c)).toEqual(h1);
      await correr(c, A0054);
      expect(await huella(c)).toEqual(h1);

      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h0);
    });
  }, 120_000);

  it("con una devolución «chat», mensaje_id y el CHECK de cuatro valores se quedan; las funciones vuelven igual", async () => {
    await enTransaccion(async (c) => {
      await correr(c, REVERSA);
      const h = await huella(c);
      for (const f of NUEVAS) expect(h.funciones[f], f).toBeNull();
      expect(h.md5).toEqual(ANTES);
      expect(h).toMatchObject({ columna: true });
      expect(h.check).toContain("'chat'::text");
      const { rows } = await c.query<{ origen_aviso: string; mensaje_id: string }>(
        "select origen_aviso, mensaje_id from public.devoluciones where id = $1",
        [devolucionChat],
      );
      expect(rows[0].origen_aviso).toBe("chat");
      expect(rows[0].mensaje_id).not.toBeNull();
      // Re-ejecutable también así.
      await correr(c, REVERSA);
      expect(await huella(c)).toEqual(h);
    });
  }, 60_000);

  it("sin0054 deja la base sin lo nuevo, y no hace nada si ya no está", async () => {
    await enTransaccion(async (c) => {
      await sin0054(c);
      const h = await huella(c);
      for (const f of NUEVAS) expect(h.funciones[f], f).toBeNull();
      expect(h).toMatchObject({ md5: ANTES, check: CHECK_DE_ANTES, columna: false });
      await sin0054(c);
      expect(await huella(c)).toEqual(h);
    });
  }, 60_000);

  it("la 0054 no aplica sin la 0053", async () => {
    await enTransaccion(async (c) => {
      await c.query("drop function public.mensajes_de_pedido_panel(uuid, integer)");
      expect(await errorSql(c, sinTransaccion(leerSql(A0054)))).toContain("Falta la 0053");
    });
  }, 60_000);

  it("reversa-0053.sql se niega con la 0054 puesta: «Primero la reversa de la 0054» (17.8)", async () => {
    await enTransaccion(async (c) => {
      const error = await errorSql(c, sinTransaccion(leerSql("supabase/reversa/reversa-0053.sql")));
      expect(error).toMatch(/Primero la reversa de la 0054/);
    });
  }, 60_000);

  it("con correo o WhatsApp, las cinco dejan lo mismo con la 0054 que sin ella, salvo CANCELAR_POR_CLIENTA (17.8)", async () => {
    const avisado = new Date(Date.now() - 3_600_000).toISOString();
    const nota = "Me escribió por WhatsApp";
    const ids = [porClienta.id, porPanel.id, entregado.id, conPreventa.id, mixto.id];
    await enTransaccion(async (c) => {
      const { rows: t } = await c.query<{ t: Date }>("select now() as t");
      const desde = t[0].t;

      async function llamarLasCinco(): Promise<void> {
        await comoUsuario(c, jefa.userId);
        await c.query("select public.cancelar_por_clienta_panel($1, 'whatsapp', $2::timestamptz, true, $3, null)", [
          porClienta.id,
          avisado,
          nota,
        ]);
        await c.query(
          `select public.cancelar_pedido_panel($1, 'error_inventario', 'credito',
                    jsonb_build_object('medio', 'correo', 'fecha', $2::text, 'telefono_coincide', true, 'nota', $3::text),
                    null)`,
          [porPanel.id, hoyCentro(), nota],
        );
        await c.query("select public.registrar_devolucion_panel($1, 'defecto', 'whatsapp', $2::timestamptz, null, $3)", [
          entregado.id,
          avisado,
          nota,
        ]);
        await c.query(
          "select public.cancelar_solo_preventa_panel($1, 'whatsapp', $2::timestamptz, true, $3, null, null, null)",
          [conPreventa.id, avisado, nota],
        );
        // Sin hora: vale now(), el mismo en las dos corridas (misma transacción).
        await c.query("select public.enviar_existencia_mixto($1, 'correo', null, $2)", [mixto.id, nota]);
        await comoPostgres(c);
      }

      async function foto(): Promise<Record<string, unknown>> {
        const { rows } = await c.query<{ f: Record<string, unknown> }>(
          `select jsonb_build_object(
             'pedidos', (select jsonb_agg(jsonb_build_object('estado', p.estado, 'origen', p.cancelado_origen,
                                                             'cancelado_en', p.cancelado_en) order by p.numero)
                           from public.pedidos p where p.id = any($1::uuid[])),
             'items', (select jsonb_agg(jsonb_build_object('preventa', i.es_preventa, 'cancelado_en', i.cancelado_en,
                                                           'causa', i.cancelacion_causa)
                                        order by p.numero, i.precio_unitario)
                         from public.pedido_items i join public.pedidos p on p.id = i.pedido_id
                        where i.pedido_id = any($1::uuid[])),
             'pagos', (select jsonb_agg(jsonb_build_object('tipo', g.tipo, 'estado', g.estado, 'monto', g.monto,
                                                           'concepto', g.concepto)
                                        order by p.numero, g.concepto, g.monto, g.estado)
                         from public.pagos g join public.pedidos p on p.id = g.pedido_id
                        where g.pedido_id = any($1::uuid[]) and g.creado_en >= $2),
             'compensaciones', (select jsonb_agg(jsonb_build_object('causa', k.causa, 'estado', k.estado,
                                                                     'opcion', k.opcion_elegida, 'pago', k.monto_de_pago,
                                                                     'credito', k.monto_credito, 'elegido_por', k.elegido_por,
                                                                     'constancia', k.constancia)
                                                  order by k.pedido_id::text, k.causa)
                                  from public.compensaciones k where k.pedido_id = any($1::uuid[])),
             'devoluciones', (select jsonb_agg(jsonb_build_object('tipo', d.tipo, 'estado', d.estado, 'origen', d.origen_aviso,
                                                                   'avisado_en', d.avisado_en, 'solicitada_en', d.solicitada_en,
                                                                   'responder', d.responder_antes_de, 'evidencias', d.evidencias))
                                from public.devoluciones d where d.pedido_id = any($1::uuid[])),
             'bitacora', (select jsonb_agg(a.tabla || ' · ' || a.accion order by a.tabla, a.accion)
                            from public.auditoria_pedidos a
                           where a.registro_id = any($1::uuid[]) and a.creado_en >= $2
                             and a.accion <> 'CANCELAR_POR_CLIENTA'),
             'avisos', (select jsonb_agg(v.tipo order by v.tipo) from public.avisos v
                         where v.pedido_id = any($1::uuid[]) and v.creado_en >= $2)) as f`,
          [ids, desde],
        );
        return rows[0].f;
      }
      const porClientaFilas = async () =>
        Number(
          (
            await c.query<{ n: string }>(
              "select count(*) as n from public.auditoria_pedidos where registro_id = $1 and accion = 'CANCELAR_POR_CLIENTA'",
              [porClienta.id],
            )
          ).rows[0].n,
        );

      await c.query("savepoint con_0054");
      await llamarLasCinco();
      const con = await foto();
      expect(await porClientaFilas()).toBe(1);
      await c.query("rollback to savepoint con_0054");

      await comoPostgres(c);
      await sin0054(c);
      await llamarLasCinco();
      const sin = await foto();
      expect(await porClientaFilas()).toBe(0);

      expect((con.pedidos as unknown[]).length).toBe(5);
      expect(con).toEqual(sin);
    });
  }, 120_000);
});

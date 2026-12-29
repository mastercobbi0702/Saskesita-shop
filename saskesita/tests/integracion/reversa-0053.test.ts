/**
 * P2·T5 · reversa-0053.sql deja la base como estaba antes de la 0053 (diseño 16.6 y 16.10):
 * - se niega mientras la 0054 siga aplicada (_constancia_chat);
 * - descarta los avisos del chat que no han salido (ultimo_error = 'reversa_0053');
 * - devuelve _premisa_aviso y _render_aviso (0039), mantenimiento_diario (0046) y tareas_hoy (0051) con su
 *   texto literal, y quita las 22 funciones nuevas;
 * - quita las tablas, sus políticas y el depósito solo si están vacíos; si no, se quedan (con
 *   _mensajes_inmutables, que es la de su disparador).
 * Ciclo: reversa → H0; reversa otra vez → H0; 0053 → H1; 0053 otra vez → H1; reversa → H0, con el chat
 * vaciado DENTRO de la transacción. La forma de los archivos solo los lee: corre siempre. Lo demás quita y
 * redefine funciones y tablas: corre SOLA,
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0053.test.ts
 */
import { createHash } from "node:crypto";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { insertarAviso, sembrarPedido } from "../helpers/avisos-sql";
import { sembrarConversacion, sembrarMensaje } from "../helpers/chat";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { DE_ANTES_0053, sin0053, sin0054, vaciarChat } from "../helpers/reversas";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const REVERSA = leerSql("supabase/reversa/reversa-0053.sql");
const M0053 = leerSql("supabase/migrations/0053_chat.sql");

/** Las 22 que la reversa quita siempre, con la firma con la que las escribe su `drop`. */
const NUEVAS = [
  "_chat_texto(text)",
  "_chat_crear_conversacion(uuid, uuid)",
  "_chat_conversacion_clienta(text, text, uuid, boolean)",
  "_chat_fotos_vivas(uuid)",
  "_chat_sin_leer_desde(uuid, text, bigint)",
  "_chat_registrar_mensaje(uuid, text, uuid, uuid, uuid, text, uuid[], bigint)",
  "mensajes_clienta(text, text, uuid, bigint, bigint)",
  "enviar_mensaje_clienta(text, text, uuid, text, text, uuid[], bigint)",
  "autorizar_foto_clienta(text, text, uuid, text, integer)",
  "registrar_foto_clienta(text, text, uuid, text, text)",
  "marcar_leida_clienta(text, text, uuid, bigint)",
  "foto_clienta(text, text, uuid, uuid)",
  "bandeja_mensajes_panel(text, text, integer)",
  "conversacion_panel(uuid, bigint, bigint)",
  "enviar_mensaje_panel(uuid, uuid, text, uuid[], bigint)",
  "abrir_conversacion_panel(uuid, uuid)",
  "marcar_leida_panel(uuid, bigint)",
  "resolver_conversacion_panel(uuid)",
  "autorizar_foto_panel(uuid, text, integer)",
  "registrar_foto_panel(uuid, text, text)",
  "mensajes_de_pedido_panel(uuid, integer)",
  "fotos_mensajes_por_borrar(integer)",
];
const nombre = (firma: string) => firma.slice(0, firma.indexOf("("));
const TODAS = [...NUEVAS.map(nombre), "_mensajes_inmutables", ...DE_ANTES_0053.map((d) => nombre(d.firma.slice("public.".length)))];

const lineas = (archivo: string, desde: number, hasta: number) =>
  leerSql(`supabase/migrations/${archivo}`).split("\n").slice(desde - 1, hasta).join("\n");
const md5 = (t: string) => createHash("md5").update(t).digest("hex");
const cuerpo = (bloque: string) => {
  const desde = bloque.indexOf("$$") + 2;
  return bloque.slice(desde, bloque.indexOf("$$", desde));
};

interface Huella {
  funciones: { firma: string; md5: string; acl: string | null }[];
  tablas: string[];
  deposito: boolean;
  politicas: string[];
}

async function huella(c: Client): Promise<Huella> {
  const funciones = (
    await c.query<{ firma: string; md5: string; acl: string | null }>(
      `select p.oid::regprocedure::text as firma, md5(pg_get_functiondef(p.oid)) as md5, p.proacl::text as acl
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)
        order by 1`,
      [TODAS],
    )
  ).rows;
  const tablas = (
    await c.query<{ t: string }>(
      `select t from unnest(array['public.conversaciones', 'public.mensajes', 'public.mensajes_fotos']) t
        where to_regclass(t) is not null order by 1`,
    )
  ).rows.map((r) => r.t);
  const deposito = (await c.query<{ e: boolean }>("select exists (select 1 from storage.buckets where id = 'mensajes') as e"))
    .rows[0].e;
  const politicas = (
    await c.query<{ p: string }>(
      `select schemaname || '.' || tablename || '.' || policyname as p from pg_policies
        where (schemaname = 'storage' and tablename = 'objects' and policyname = 'mensajes_select_personal')
           or (schemaname = 'public' and tablename in ('conversaciones', 'mensajes', 'mensajes_fotos'))
        order by 1`,
    )
  ).rows.map((r) => r.p);
  return { funciones, tablas, deposito, politicas };
}

/** md5 crudo de las cuatro que la 0053 redefine, en el orden de DE_ANTES_0053. */
async function md5DeLasCuatro(c: Client): Promise<string[]> {
  const { rows } = await c.query<{ md5: string }>(
    `select md5(p.prosrc) as md5 from unnest($1::text[]) with ordinality f(firma, n)
       join pg_proc p on p.oid = to_regprocedure(f.firma) order by f.n`,
    [DE_ANTES_0053.map((d) => d.firma)],
  );
  return rows.map((r) => r.md5);
}

const reversa = (c: Client) => errorSql(c, sinTransaccion(REVERSA));
const aplicar = (c: Client) => errorSql(c, sinTransaccion(M0053));

describe("reversa-0053.sql · forma", () => {
  it("devuelve las cuatro funciones con el texto literal de su última versión, y su comprobación lleva sus md5", () => {
    for (const d of DE_ANTES_0053) {
      const bloque = lineas(d.archivo, d.desde, d.hasta);
      expect(bloque.startsWith(`create or replace function ${d.firma.replace("(public.avisos)", "(p_aviso public.avisos)")}`), d.firma).toBe(true);
      expect(REVERSA, d.firma).toContain(bloque);
      expect(md5(cuerpo(bloque)), d.firma).toBe(d.md5);
      expect(REVERSA, d.firma).toContain(`'${d.md5}'`);
    }
  });

  it("quita las 22 funciones nuevas, que son todas las que la 0053 crea salvo la del disparador y las cuatro redefinidas", () => {
    for (const f of NUEVAS) expect(REVERSA, f).toContain(`drop function if exists public.${f};`);
    const creadas = [...M0053.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]);
    expect([...new Set(creadas)].sort()).toEqual([...TODAS].sort());
    expect(REVERSA).toContain("drop function if exists public._mensajes_inmutables();");
    expect(REVERSA).toContain("drop table public.mensajes_fotos, public.mensajes, public.conversaciones;");
  });

  it("guarda de la 0054, avisos descartados, tablas y depósito solo vacíos; begin, commit y notify", () => {
    expect(REVERSA).toMatch(/to_regprocedure\('public\._constancia_chat\(uuid,text\)'\) is not null/);
    expect(REVERSA).toContain("Primero la reversa de la 0054");
    expect(REVERSA).toContain("ultimo_error = 'reversa_0053'");
    expect(REVERSA).toContain("not exists (select 1 from storage.objects where bucket_id = 'mensajes')");
    expect(REVERSA).toMatch(/^begin;$/m);
    expect(REVERSA).toMatch(/^commit;$/m);
    expect(REVERSA).toContain("set local lock_timeout = '5s';");
    expect(REVERSA).toContain("notify pgrst, 'reload schema';");
  });
});

describe.skipIf(!ACTIVA)("reversa-0053.sql · en la base (transacción que se deshace)", () => {
  it("ida, vuelta y otra vez ida: reversa → H0 dos veces, 0053 → H1 dos veces, reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      // P6·T3: con la 0054 puesta, reversa-0053.sql se niega; sin0054 la quita antes (se deshace con la transacción).
      await sin0054(c);
      await vaciarChat(c);
      const h1 = await huella(c);
      expect(h1.tablas).toHaveLength(3);
      expect(h1.funciones).toHaveLength(27);

      expect(await reversa(c)).toBeNull();
      const h0 = await huella(c);
      expect(h0).toMatchObject({ tablas: [], deposito: false, politicas: [] });
      expect(h0.funciones.map((f) => f.firma).sort()).toEqual(
        ["_premisa_aviso(avisos)", "_render_aviso(avisos)", "mantenimiento_diario()", "tareas_hoy()"].sort(),
      );
      expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES_0053.map((d) => d.md5));

      expect(await reversa(c)).toBeNull();
      expect(await huella(c)).toEqual(h0);
      expect(await aplicar(c)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await aplicar(c)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await reversa(c)).toBeNull();
      expect(await huella(c)).toEqual(h0);
    });
  }, 120_000);

  it("con datos: las tablas, sus políticas y _mensajes_inmutables se quedan; las funciones vuelven; los avisos pendientes se descartan", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      // P6·T3: con la 0054 puesta, reversa-0053.sql se niega; sin0054 la quita antes (se deshace con la transacción).
      await sin0054(c);
      const { rows } = await c.query<{ id: string }>(
        "insert into public.clientes (nombre, email) values ('QA reversa', $1) returning id",
        [`${MARCA}-reversa-0053@saskesita.test`],
      );
      const conv = await sembrarConversacion({ clienteId: rows[0].id }, c);
      const m = await sembrarMensaje({ conversacionId: conv, autor: "clienta" }, c);
      const p = await sembrarPedido(c);
      const datos = { conversacion_id: conv, mensaje_id: m };
      const pendiente = await insertarAviso(c, { pedidoId: p.id, tipo: "te_contestamos", datos });
      const enviado = await insertarAviso(c, {
        pedidoId: p.id,
        tipo: "tienda_mensaje_nuevo",
        para: "tienda",
        datos,
        enviadoEn: new Date().toISOString(),
      });

      expect(await reversa(c)).toBeNull();
      const h = await huella(c);
      expect(h.tablas).toEqual(["public.conversaciones", "public.mensajes", "public.mensajes_fotos"]);
      expect(h.politicas).toEqual(
        expect.arrayContaining([
          "public.conversaciones.conversaciones_lee_personal",
          "public.mensajes.mensajes_lee_personal",
          "public.mensajes_fotos.mensajes_fotos_lee_personal",
        ]),
      );
      expect(h.funciones.map((f) => f.firma)).toContain("_mensajes_inmutables()");
      expect(h.funciones).toHaveLength(5);
      expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES_0053.map((d) => d.md5));
      const { rows: avisos } = await c.query<{ id: string; ultimo_error: string | null; descartado: boolean }>(
        "select id::text, ultimo_error, descartado_en is not null as descartado from public.avisos where id = any($1::bigint[]) order by id",
        [[pendiente, enviado]],
      );
      expect(avisos).toEqual([
        { id: String(pendiente), ultimo_error: "reversa_0053", descartado: true },
        { id: String(enviado), ultimo_error: null, descartado: false },
      ]);
      // Y la 0053 se vuelve a aplicar encima de lo que se quedó.
      expect(await aplicar(c)).toBeNull();
      expect((await huella(c)).funciones).toHaveLength(27);
    });
  }, 120_000);

  it("se niega con la 0054 puesta: «Primero la reversa de la 0054»", async () => {
    // P6·T3: la 0054 de verdad ya está en la pila (antes, un _constancia_chat de mentira).
    await enTransaccion(async (c) => {
      const { rows } = await c.query<{ con0054: boolean }>(
        "select to_regprocedure('public._constancia_chat(uuid,text)') is not null as con0054",
      );
      expect(rows[0].con0054).toBe(true);
      expect(await reversa(c)).toMatch(/Primero la reversa de la 0054/);
    });
  }, 60_000);

  it("sin0053 quita la 0054 y la 0053 (y no hace nada la segunda vez)", async () => {
    await enTransaccion(async (c) => {
      await sin0053(c);
      const { rows } = await c.query<{ sin: boolean; sin0054: boolean }>(
        `select to_regprocedure('public.mensajes_clienta(text,text,uuid,bigint,bigint)') is null as sin,
                to_regprocedure('public._constancia_chat(uuid,text)') is null as sin0054`,
      );
      expect(rows[0]).toEqual({ sin: true, sin0054: true });
      expect(await md5DeLasCuatro(c)).toEqual(DE_ANTES_0053.map((d) => d.md5));
      await sin0053(c);
    });
  }, 120_000);
});

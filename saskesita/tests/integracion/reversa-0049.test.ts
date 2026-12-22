/**
 * B5 T11 · reversa-0049.sql regresa las 23 funciones que la 0049 redefine a su
 * definición vigente de antes (copia literal de la 0036, la 0039, la 0042 y la
 * 0048, con los mismos permisos), quita lo que la 0049 creó (las 5 funciones
 * nuevas y sus 3 triggers; trg_inventario_avisame se queda, es de la 0039) y
 * vuelve el CHECK de descarte_motivo a los dos valores de la 0036.
 * Huella: md5 de pg_get_functiondef de las funciones (y sus permisos), los
 * triggers y el CHECK. Reversa → H0; reversa otra vez → H0; 0049 → H1; 0049
 * otra vez → H1; reversa → H0. No corre si la 0050 sigue aplicada (cada caso la
 * quita antes con sin0050, en su transacción; B6 T9), ni con lo
 * adelantado de una preventa ya devuelto «sin pena» (una «no_liquidado» viva sin
 * renglones): _bolsa_caida y _compensar_recibido de antes lo restarían otra vez
 * como retenido. B5-bis T14: tampoco con el paquete de la preventa por volver en
 * un pedido sin cancelar (7.4): registrar_regreso_paquete de antes repondría
 * también lo de existencia. Corre todo DENTRO de una transacción que se deshace. Toma
 * candados fuertes (productos, variantes, inventario y compensaciones), así que
 * corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0049.test.ts
 */
import { readdirSync } from "node:fs";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { sin0050, sinDatosDe0049 } from "../helpers/reversas";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

const A0036 = "0036_pedido_confiable.sql";
const A0039 = "0039_avisame.sql";
const A0042 = "0042_panel_hoy.sql";
const A0048 = "0048_postventa_dinero.sql";

/** Las 23 que la 0049 redefine y la migración con su definición vigente antes de la 0049 (R1). */
const REDEFINIDAS: { firma: string; archivo: string }[] = [
  // T13 (1): la clave del aviso a la tienda distingue cada elección.
  {
    firma:
      "_aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)",
    archivo: A0048,
  },
  // B6 T10 (4): un candado por suscripción (sin «Avísame» duplicado).
  { firma: "_avisame_encolar(uuid)", archivo: A0039 },
  // H01: solo «ya llegó».
  { firma: "_avisame_por_inventario()", archivo: A0039 },
  // PV-06 (revisión de T7): lo devuelto «sin pena» ya no se resta como retenido.
  { firma: "_bolsa_caida(uuid)", archivo: A0036 },
  // B7 T0 (2): recorre las suscripciones en orden de id (la 0040 solo crea un stub si no existe).
  { firma: "_disparar_avisame_preventa(uuid)", archivo: A0039 },
  // B5-bis T14 (1, 2 y 4): solo la preventa después del saldo y con su paquete de vuelta.
  {
    firma: "_cancelacion_clienta(uuid,timestamp with time zone,uuid[],jsonb)",
    archivo: A0036,
  },
  // T12 (4).
  {
    firma: "_cancelar_renglones_preventa(uuid,uuid[],text,text)",
    archivo: A0048,
  },
  { firma: "_compensar_recibido(uuid,uuid,text,boolean)", archivo: A0048 },
  // B5-bis T14 (1): «Mi pedido» la ofrece también con el saldo aprobado.
  { firma: "_mi_pedido_cancelacion(uuid)", archivo: A0048 },
  // T13 (9): monto_transferir y transferido_en.
  { firma: "_mi_pedido_compensaciones(uuid,boolean)", archivo: A0048 },
  // T12 (5): a_devolver con lo recibido de un «monto incompleto».
  { firma: "_render_aviso_pedido(avisos)", archivo: A0048 },
  // PV-06: la bandera del plazo nuevo.
  { firma: "_revertir_pena_preventa(uuid,date)", archivo: A0036 },
  // T12 (3 y 4).
  { firma: "_vencer_preventa(uuid,uuid)", archivo: A0048 },
  // T12 (6).
  {
    firma: "aprobar_revision(uuid,uuid[],numeric,text,text,date)",
    archivo: A0048,
  },
  // T13 (2): REPOSICION_HECHA por envío y EXISTENCIA_YA_ENVIADA.
  {
    firma: "cancelar_pedido_panel(uuid,text,text,jsonb,text)",
    archivo: A0048,
  },
  // B6 T10 (2): la fecha del aviso no puede ser anterior a la compra.
  {
    firma: "cancelar_por_clienta_panel(uuid,text,timestamp with time zone,boolean,text,uuid[])",
    archivo: A0036,
  },
  { firma: "descartar_oferta_retraso(uuid,text,text)", archivo: A0036 },
  // B5-bis T15 (5): el cron de avisos barre «Avísame».
  { firma: "disparar_avisos()", archivo: A0036 },
  // B5-bis T14 (4): con el pedido vivo solo se repone lo cancelado (no lo de existencia).
  { firma: "paquetes_por_volver()", archivo: A0048 },
  { firma: "registrar_regreso_paquete(uuid,boolean,text)", archivo: A0048 },
  // T12 (7): la reclamación repuesta sin guía y las preventas sin pieza.
  { firma: "tareas_hoy()", archivo: A0042 },
  // B7-bis T1 (5; FX-07/3): con el cupón y solo lo vendido, como «Productos» de Reportes.
  { firma: "ventas_por_mes(integer)", archivo: A0042 },
  // B7-quater T1 ([7]): «Cuándo lo pidió» vacío llega nulo y lo pone la base (now()).
  {
    firma: "enviar_existencia_mixto(uuid,text,timestamp with time zone,text)",
    archivo: A0036,
  },
];
/** Las que la 0049 crea. */
const NUEVAS = [
  "_avisame_por_producto()",
  "_avisame_por_variante()",
  "_productos_fecha_con_pedidos()",
  "cancelar_solo_preventa_panel(uuid,text,timestamp with time zone,boolean,text,numeric,text,date)",
  "dar_plazo_nuevo_preventa(uuid,text,text)",
];
const nombreDe = (firma: string) => firma.slice(0, firma.indexOf("("));
const NOMBRES = [
  ...new Set([...REDEFINIDAS.map((r) => r.firma), ...NUEVAS].map(nombreDe)),
];
/** Los triggers de la 0049 (trg_inventario_avisame es de la 0039: la 0049 lo vuelve a crear igual). */
const TRIGGERS = [
  "trg_inventario_avisame",
  "trg_productos_avisame",
  "trg_productos_fecha_con_pedidos",
  "trg_variantes_avisame",
];
const CHECK = "compensaciones_descarte_motivo_check";
/** El CHECK de la columna, como lo dejó la 0036 (0036:349). */
const CHECK_0036 =
  "CHECK ((descarte_motivo = ANY (ARRAY['ya_llego'::text, 'si_viene_con_fecha'::text])))";
const CHECK_0049 = "CHECK ((descarte_motivo = 'ya_llego'::text))";

const definicion = (nombre: string) =>
  new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");

/** La sentencia completa (de `create` a `$$;`) de la ÚLTIMA definición de `nombre` en `sql`. */
function sentencia(sql: string, nombre: string): string {
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`No hay definición de ${nombre}`);
  const desde = todas[todas.length - 1].index;
  const cuerpo = sql.indexOf("$$", desde) + 2;
  const cierre = sql.indexOf("$$", cuerpo);
  return sql.slice(desde, sql.indexOf(";", cierre) + 1);
}

/** El cuerpo (lo que Postgres guarda en prosrc) de la ÚLTIMA definición de `nombre` en `sql`. */
function cuerpo(sql: string, nombre: string): string {
  const s = sentencia(sql, nombre);
  const desde = s.indexOf("$$") + 2;
  return s.slice(desde, s.indexOf("$$", desde));
}

/**
 * La última migración anterior a la 0049 que define `nombre`. Solo cuentan las
 * definiciones al principio de la línea: la 0040 crea un stub de
 * _disparar_avisame_preventa dentro de un `do $$` (sangrado) solo si no existe,
 * y no reemplaza a la de la 0039 (B7 T0, 2).
 */
function ultimaAntesDe0049(nombre: string): string | undefined {
  const deVerdad = new RegExp(`^create (or replace )?function public\\.${nombre}\\(`, "m");
  return readdirSync(new URL("../../supabase/migrations/", import.meta.url))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0049")
    .sort()
    .filter((f) => deVerdad.test(leerSql(`supabase/migrations/${f}`)))
    .pop();
}

interface Funcion {
  firma: string;
  md5: string;
  acl: string;
  definer: boolean;
  config: string;
}
interface Huella {
  funciones: Funcion[];
  triggers: string[];
  check: string | null;
  validado: boolean | null;
  version: number;
}

async function huella(c: Client): Promise<Huella> {
  const funciones = (
    await c.query<Funcion>(
      `select p.oid::regprocedure::text as firma, md5(pg_get_functiondef(p.oid)) as md5,
              p.proacl::text as acl, p.prosecdef as definer, p.proconfig::text as config
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)
        order by 1`,
      [NOMBRES],
    )
  ).rows;
  const { rows } = await c.query<Omit<Huella, "funciones">>(
    `select
       coalesce((select array_agg(tgname::text order by tgname::text collate "C") from pg_trigger
                  where not tgisinternal and tgname = any($1)), '{}') as triggers,
       (select pg_get_constraintdef(oid) from pg_constraint
         where conrelid = 'public.compensaciones'::regclass and conname = $2) as check,
       (select convalidated from pg_constraint
         where conrelid = 'public.compensaciones'::regclass and conname = $2) as validado,
       public.version_esquema() as version`,
    [TRIGGERS, CHECK],
  );
  return { funciones, ...rows[0] };
}

async function prosrc(c: Client, firma: string): Promise<string> {
  const { rows } = await c.query<{ src: string }>(
    "select prosrc as src from pg_proc where oid = $1::regprocedure",
    [`public.${firma}`],
  );
  return rows[0].src;
}

/** Un mixto con lo adelantado de su preventa ya devuelto «sin pena» (como dar_plazo_nuevo_preventa, rama sin pieza). */
async function sembrarSinPena(
  c: Client,
): Promise<{ id: string; numero: string; compensacion: string }> {
  const p = await sembrarPedido(c, {
    estado: "pagado",
    pagos: [{ estado: "aprobado" }],
    renglones: [{ precio: 300 }, { precio: 200, preventa: true }],
  });
  await c.query(
    `update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
      where pedido_id = $1 and es_preventa`,
    [p.id],
  );
  const { rows } = await c.query<{ id: string }>(
    `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado, nota)
     values ($1, 'no_liquidado', '{reembolso,credito}', 100, 'esperando_eleccion',
             'Sin pena (cláusula 6.9): falla_nuestra · prueba de la reversa')
     returning id`,
    [p.id],
  );
  return { id: p.id, numero: p.numero, compensacion: rows[0].id };
}

// Solo lee archivos: corre siempre, con o sin la base local y sin PRUEBA_ENCENDIDO (B5-bis T17).
describe("reversa-0049.sql · copia literal (R1)", () => {
  const REVERSA_SQL = leerSql("supabase/reversa/reversa-0049.sql");

  it("la definición vigente de cada función antes de la 0049 es la que copia la reversa, literal (R1)", () => {
    for (const r of REDEFINIDAS) {
      const nombre = nombreDe(r.firma);
      expect(ultimaAntesDe0049(nombre), r.firma).toBe(r.archivo);
      const antes = sentencia(
        leerSql(`supabase/migrations/${r.archivo}`),
        nombre,
      );
      expect(REVERSA_SQL, r.firma).toContain(antes);
    }
    // La 0049 redefine estas 23 y crea estas 5: ni una más.
    const en0049 = [
      ...leerSql("supabase/migrations/0049_preventas_avisame.sql").matchAll(
        /create (?:or replace )?function public\.([a-z_0-9]+)\(/g,
      ),
    ].map((m) => m[1]);
    expect([...new Set(en0049)].sort()).toEqual([...NOMBRES].sort());
  });
});

describe.skipIf(!ACTIVA)("reversa-0049.sql", () => {
  const MIGRACION = sinTransaccion(
    leerSql("supabase/migrations/0049_preventas_avisame.sql"),
  );
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0049.sql"));

  it("reversa → H0; reversa otra vez → H0; 0049 → H1; 0049 otra vez → H1; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await sin0050(c); // la cadena se revierte de la 0050 hacia atrás (B6 T9)
      await sinDatosDe0049(c); // lo que otras corridas dejaron en la base local
      const h1 = await huella(c);
      expect(h1.funciones.map((f) => f.firma).sort()).toEqual(
        [...REDEFINIDAS.map((r) => r.firma), ...NUEVAS].sort(),
      );
      expect(h1).toMatchObject({
        triggers: TRIGGERS,
        check: CHECK_0049,
        validado: true,
        version: 36,
      });

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huella(c);
      expect(h0).toMatchObject({
        triggers: ["trg_inventario_avisame"],
        check: CHECK_0036,
        validado: true,
        version: 36,
      });
      expect(h0.funciones.map((f) => f.firma).sort()).toEqual(
        REDEFINIDAS.map((r) => r.firma).sort(),
      );
      // Cada función, con el cuerpo exacto de su definición de antes y los mismos permisos,
      // security definer y search_path que con la 0049, que los repitió (R3).
      const de = (h: Huella, firma: string) =>
        h.funciones.find((f) => f.firma === firma)!;
      for (const r of REDEFINIDAS) {
        expect(await prosrc(c, r.firma), r.firma).toBe(
          cuerpo(
            leerSql(`supabase/migrations/${r.archivo}`),
            nombreDe(r.firma),
          ),
        );
        const antes = de(h0, r.firma);
        const con = de(h1, r.firma);
        expect(
          { acl: antes.acl, definer: antes.definer, config: antes.config },
          r.firma,
        ).toEqual({ acl: con.acl, definer: con.definer, config: con.config });
        expect(antes.md5, r.firma).not.toBe(con.md5);
      }

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h0);

      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(h1);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h0);
    });
  });

  it("tras la reversa, el CHECK de la 0036 vuelve a aceptar «Sí viene, con fecha», y la 0049 aplica encima de esa fila", async () => {
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      expect(await errorSql(c, REVERSA)).toBeNull();
      const p = await sembrarPedido(c, { estado: "cancelado", pagos: [] });
      // El CHECK de la 0036 acepta los dos motivos (sin triggers: el tope no viene al caso; el CHECK sí corre).
      await c.query("set local session_replication_role = replica");
      expect(
        await errorSql(
          c,
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado, descarte_motivo)
           values ($1, 'retraso', '{reembolso}', 50, 'sin_efecto', 'si_viene_con_fecha')`,
          [p.id],
        ),
      ).toBeNull();
      expect(
        await errorSql(
          c,
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado, descarte_motivo)
           values ($1, 'retraso', '{reembolso}', 50, 'sin_efecto', 'otro')`,
          [p.id],
        ),
      ).toMatch(/compensaciones_descarte_motivo_check/);
      await c.query("set local session_replication_role = origin");
      // Con la fila vieja, la 0049 vuelve a aplicar: el CHECK nuevo queda NOT VALID.
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toMatchObject({
        check: `${CHECK_0049} NOT VALID`,
        validado: false,
      });
    });
  });

  it("no corre si la 0050 sigue aplicada (cualquiera de sus dos funciones basta)", async () => {
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      await c.query(
        `do $$ begin
           if to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is null then
             create function public.pendientes_aviso_privacidad(boolean)
               returns text[] language sql as 'select ''{}''::text[]';
           end if;
         end $$`,
      );
      expect(await errorSql(c, REVERSA)).toMatch(/0050/);
      expect((await huella(c)).triggers).toEqual(TRIGGERS);
    });
    // Solo baja_boletin(uuid), sin pendientes_aviso_privacidad: también se detiene.
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      await c.query(
        `do $$ begin
           if to_regprocedure('public.pendientes_aviso_privacidad(boolean)') is not null then
             drop function public.pendientes_aviso_privacidad(boolean);
           end if;
           if to_regprocedure('public.baja_boletin(uuid)') is null then
             create function public.baja_boletin(uuid) returns void language sql as 'select';
           end if;
         end $$`,
      );
      expect(await errorSql(c, REVERSA)).toMatch(/0050/);
      expect((await huella(c)).triggers).toEqual(TRIGGERS);
    });
  });

  // Revisión de T7: la «no_liquidado» de «sin pena» nace sin renglones. _bolsa_caida (0036) y
  // _compensar_recibido (0048) solo restan las ligadas: en una caída posterior el anticipo se
  // restaría otra vez como retenido (un mixto perdería lo de existencia y el envío).
  it("no corre con lo adelantado de una preventa ya devuelto «sin pena»; ligada a sus renglones, sí", async () => {
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      const s = await sembrarSinPena(c);
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 pedido\(s\) con lo adelantado de una preventa ya devuelto «sin pena»/,
      );
      expect((await huella(c)).funciones.map((f) => f.firma)).toContain(
        "dar_plazo_nuevo_preventa(uuid,text,text)",
      );

      // Ligada al renglón de la pena (como las de la 0036), la cuenta de antes ya la ve.
      await c.query(
        `insert into public.compensacion_renglones (pedido_item_id, compensacion_id)
         select i.id, $2 from public.pedido_items i where i.pedido_id = $1 and i.es_preventa`,
        [s.id, s.compensacion],
      );
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  // B5-bis T14 (7.4): cancelar solo la preventa con su paquete en camino deja el pedido vivo con la
  // marca de «Paquete por volver»; registrar_regreso_paquete de antes repondría también lo de existencia.
  it("no corre con el paquete de la preventa por volver en un pedido sin cancelar; cancelado, sí", async () => {
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      const p = await sembrarPedido(c, {
        estado: "enviado",
        pagos: [{ estado: "aprobado" }],
        renglones: [{ precio: 300 }, { precio: 200, preventa: true }],
      });
      await c.query("set local session_replication_role = replica");
      await c.query("update public.pedidos set regreso_pendiente_desde = now() where id = $1", [p.id]);
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 pedido\(s\) sin cancelar con el paquete de la preventa por volver/,
      );
      expect((await huella(c)).funciones.map((f) => f.firma)).toContain(
        "cancelar_solo_preventa_panel(uuid,text,timestamp with time zone,boolean,text,numeric,text,date)",
      );
      await c.query("set local session_replication_role = replica");
      await c.query("update public.pedidos set estado = 'cancelado' where id = $1", [p.id]);
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });

  it("una «sin pena» ya cancelada, o sin renglón de la pena en el pedido, no la detiene", async () => {
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      const s = await sembrarSinPena(c);
      await c.query(
        "update public.compensaciones set estado = 'cancelada' where id = $1",
        [s.compensacion],
      );
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
    await enTransaccion(async (c) => {
      await sin0050(c);
      await sinDatosDe0049(c);
      const s = await sembrarSinPena(c);
      await c.query("set local session_replication_role = replica");
      await c.query(
        "update public.pedido_items set cancelado_en = null, cancelacion_causa = null where pedido_id = $1",
        [s.id],
      );
      await c.query("set local session_replication_role = origin");
      expect(await errorSql(c, REVERSA)).toBeNull();
    });
  });
});

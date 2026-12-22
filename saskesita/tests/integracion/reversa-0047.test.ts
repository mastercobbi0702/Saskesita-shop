/**
 * B3 T18 · reversa-0047.sql regresa las 8 funciones que la 0047 redefine a su
 * definición vigente de antes (copia literal de la 0036, con los mismos
 * permisos; _premisa_aviso_pedido es el cuerpo de _premisa_aviso de la 0036,
 * que la 0039 renombró) y la vista v_pagos_esperando a la de la 0036. Quita lo
 * que la 0047 creó: _pago_sin_subida, _regla_vencida_aplicada (B7-ter T1),
 * _preventa_caida y _limite_saldo_vencido (B7-ter T1, revisión),
 * registrar_clienta_escribio, la columna pagos.clienta_escribio_en y la clave
 * plazos.sin_intentos_espera_horas.
 * Huella: md5 de pg_get_functiondef de las 13 funciones (y sus permisos),
 * pg_get_viewdef de la vista, la columna y la clave. Reversa → H0; 0047 → H1;
 * 0047 otra vez → H1; reversa → H0. La reversa no corre si hay un pago
 * pendiente con la marca «Me escribió a tiempo» ni si la 0048 sigue aplicada
 * (las demás pruebas la quitan antes con sin0048, en la misma transacción).
 * Corre la reversa y la migración DENTRO de una transacción que se deshace.
 * Toma candados fuertes (pagos, configuración y la vista), así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0047.test.ts
 */
import { readdirSync } from "node:fs";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { sembrarPedido } from "../helpers/avisos-sql";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { sin0048 } from "../helpers/reversas";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

const ARCHIVO_0036 = "0036_pedido_confiable.sql";

/**
 * Las 8 que la 0047 redefine. Todas tienen su definición vigente en la 0036
 * (R1); `enArchivo` es el nombre con que la 0036 la define: la 0039 renombró
 * _premisa_aviso a _premisa_aviso_pedido sin tocar su cuerpo.
 */
const REDEFINIDAS = [
  {
    firma: "_comprobantes_antes_insertar()",
    enArchivo: "_comprobantes_antes_insertar",
  },
  { firma: "_premisa_aviso_pedido(avisos)", enArchivo: "_premisa_aviso" },
  // B7-ter T1 (revisión, D-a): la fecha de la transferencia no puede ser anterior a la compra.
  {
    firma: "adjuntar_comprobante_panel(uuid,text,text,text,date)",
    enArchivo: "adjuntar_comprobante_panel",
  },
  {
    firma: "aprobar_revision(uuid,uuid[],numeric,text,text,date)",
    enArchivo: "aprobar_revision",
  },
  {
    firma: "cerrar_revision_sin_aviso(uuid,text,text)",
    enArchivo: "cerrar_revision_sin_aviso",
  },
  {
    firma: "liberar_reservas_vencidas()",
    enArchivo: "liberar_reservas_vencidas",
  },
  // B3-bis T21: rondas_previas lleva faltante («Mi pedido» dice cuánto falta).
  { firma: "mi_pedido(text,text,uuid)", enArchivo: "mi_pedido" },
  {
    firma: "rechazar_revision(uuid,uuid[],text,text,numeric)",
    enArchivo: "rechazar_revision",
  },
];
/** Las que la 0047 crea. */
const NUEVAS = [
  "_limite_saldo_vencido(uuid)", // B7-ter T1 (revisión)
  "_pago_sin_subida(uuid)",
  "_preventa_caida(uuid)", // B7-ter T1 (revisión)
  "_regla_vencida_aplicada(uuid)", // B7-ter T1
  "registrar_clienta_escribio(uuid,timestamp with time zone,text)",
];
const nombreDe = (firma: string) => firma.slice(0, firma.indexOf("("));
const NOMBRES = [...REDEFINIDAS.map((r) => r.firma), ...NUEVAS].map(nombreDe);

const definicion = (nombre: string) =>
  new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");

/** El cuerpo (lo que Postgres guarda en prosrc) de la ÚLTIMA definición de `nombre` en `sql`. */
function cuerpo(sql: string, nombre: string): string {
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`No hay definición de ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}

/** La última migración anterior a la 0047 que define `nombre`. */
function ultimaAntesDe0047(nombre: string): string | undefined {
  return readdirSync(new URL("../../supabase/migrations/", import.meta.url))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0047")
    .sort()
    .filter((f) => definicion(nombre).test(leerSql(`supabase/migrations/${f}`)))
    .pop();
}

/** El texto de la vista de la 0036 (0036:2002-2026), del create al punto y coma. */
function vistaDe0036(): string {
  const sql = leerSql(`supabase/migrations/${ARCHIVO_0036}`);
  const desde = sql.indexOf(
    "create view public.v_pagos_esperando with (security_invoker = on) as",
  );
  if (desde < 0) throw new Error("La 0036 no crea v_pagos_esperando");
  return sql.slice(desde, sql.indexOf(";", desde) + 1);
}

interface Huella {
  funciones: {
    firma: string;
    md5: string;
    acl: string;
    definer: boolean;
    config: string;
  }[];
  vista: string;
  vista_acl: string;
  vista_opciones: string;
  vista_columnas: string;
  columna: boolean;
  espera: number | null;
  version: number;
}

async function huella(c: Client): Promise<Huella> {
  const funciones = (
    await c.query<Huella["funciones"][number]>(
      `select p.oid::regprocedure::text as firma, md5(pg_get_functiondef(p.oid)) as md5,
              p.proacl::text as acl, p.prosecdef as definer, p.proconfig::text as config
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)
        order by 1`,
      [NOMBRES],
    )
  ).rows;
  const { rows } = await c.query<Omit<Huella, "funciones">>(
    `select pg_get_viewdef('public.v_pagos_esperando'::regclass) as vista,
            v.relacl::text as vista_acl, v.reloptions::text as vista_opciones,
            (select string_agg(a.attname, ',' order by a.attnum) from pg_attribute a
              where a.attrelid = v.oid and a.attnum > 0 and not a.attisdropped) as vista_columnas,
            exists (select 1 from pg_attribute
                     where attrelid = 'public.pagos'::regclass and attname = 'clienta_escribio_en'
                       and not attisdropped) as columna,
            (select (valor->>'sin_intentos_espera_horas')::int from public.configuracion
              where clave = 'plazos') as espera,
            public.version_esquema() as version
       from pg_class v where v.oid = 'public.v_pagos_esperando'::regclass`,
  );
  return { funciones, ...rows[0] };
}

async function prosrc(c: Client, firma: string): Promise<string> {
  const { rows } = await c.query<{ src: string }>(
    `select prosrc as src from pg_proc where oid = $1::regprocedure`,
    [`public.${firma}`],
  );
  return rows[0].src;
}

describe.skipIf(!ACTIVA)("reversa-0047.sql", () => {
  const MIGRACION = sinTransaccion(
    leerSql("supabase/migrations/0047_pagos_comprobantes.sql"),
  );
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0047.sql"));

  it("la definición vigente de cada función redefinida es la de la 0036 (R1)", () => {
    for (const r of REDEFINIDAS) {
      const nombre = nombreDe(r.firma);
      if (nombre === r.enArchivo)
        expect(ultimaAntesDe0047(nombre), r.firma).toBe(ARCHIVO_0036);
      else {
        // _premisa_aviso_pedido nace del rename de la 0039: nadie la define con create.
        expect(ultimaAntesDe0047(nombre), r.firma).toBeUndefined();
        expect(leerSql("supabase/migrations/0039_avisame.sql")).toContain(
          `alter function public.${r.enArchivo}(public.avisos) rename to ${nombre};`,
        );
      }
    }
    // Ninguna migración entre la 0036 y la 0047 redefine la vista (la 0042 solo la lee).
    for (const f of readdirSync(
      new URL("../../supabase/migrations/", import.meta.url),
    ).filter(
      (f) => /^\d{4}_.*\.sql$/.test(f) && f.slice(0, 4) > "0036" && f < "0047",
    ))
      expect(leerSql(`supabase/migrations/${f}`), f).not.toMatch(
        /(create( or replace)?|drop|alter) view (if exists )?public\.v_pagos_esperando/,
      );
  });

  it("reversa → H0; 0047 → H1; 0047 otra vez → H1; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await sin0048(c); // la cadena se revierte de la 0050 hacia atrás
      const h1 = await huella(c);
      expect(h1.funciones.map((f) => f.firma).sort()).toEqual(
        [...REDEFINIDAS.map((r) => r.firma), ...NUEVAS].sort(),
      );
      expect(h1).toMatchObject({ columna: true, espera: 72, version: 36 });
      expect(
        h1.vista_columnas.endsWith(",clienta_escribio_en,sin_subida"),
      ).toBe(true);

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huella(c);
      expect(h0).toMatchObject({ columna: false, espera: null, version: 36 });
      expect(h0.funciones.map((f) => f.firma)).toEqual(
        REDEFINIDAS.map((r) => r.firma),
      );
      // Cada función, con el cuerpo exacto de la 0036.
      const sql0036 = leerSql(`supabase/migrations/${ARCHIVO_0036}`);
      for (const r of REDEFINIDAS)
        expect(await prosrc(c, r.firma), r.firma).toBe(
          cuerpo(sql0036, r.enArchivo),
        );
      // Mismos permisos, security definer y search_path que con la 0047 (que no los cambió).
      const sinMd5 = (h: Huella) =>
        h.funciones
          .filter((f) => !NUEVAS.includes(f.firma))
          .map(({ md5: _md5, ...resto }) => resto);
      expect(sinMd5(h0)).toEqual(sinMd5(h1));
      // La vista es la de la 0036: misma definición que una copia de su texto,
      // con los mismos permisos y security_invoker.
      await c.query(
        vistaDe0036().replace(
          "public.v_pagos_esperando",
          "public.v_pagos_esperando_0036",
        ),
      );
      const { rows: copia } = await c.query<{ def: string }>(
        "select pg_get_viewdef('public.v_pagos_esperando_0036'::regclass) as def",
      );
      expect(h0.vista).toBe(copia[0].def);
      await c.query("drop view public.v_pagos_esperando_0036");
      expect(h0.vista_columnas).not.toContain("clienta_escribio_en");
      expect(h0.vista_columnas).not.toContain("sin_subida");
      expect(h0.vista_opciones).toBe("{security_invoker=on}");
      expect(h0.vista_acl).toBe(h1.vista_acl);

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

  it("no corre si hay un pago pendiente con la marca «Me escribió a tiempo»", async () => {
    await enTransaccion(async (c) => {
      await sin0048(c);
      const marcar = (pagoId: string | null, id: string) =>
        c.query(
          "update public.pagos set clienta_escribio_en = $1 where id = $2",
          [pagoId, id],
        );
      // Un pago ya aprobado con la marca: es historia, no detiene la reversa.
      const aprobado = await sembrarPedido(c, {
        estado: "pagado",
        pagos: [{ estado: "aprobado" }],
      });
      await marcar(
        new Date(Date.now() - 3600e3).toISOString(),
        aprobado.pagoIds[0],
      );
      const pendiente = await sembrarPedido(c);
      await marcar(
        new Date(Date.now() - 3600e3).toISOString(),
        pendiente.pagoIds[0],
      );

      expect(await errorSql(c, REVERSA)).toMatch(
        /Hay 1 pago\(s\) pendiente\(s\) con clienta_escribio_en/,
      );
      expect(await huella(c)).toMatchObject({ columna: true, espera: 72 });

      // Sin la marca en el pendiente, la reversa corre.
      await marcar(null, pendiente.pagoIds[0]);
      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toMatchObject({ columna: false, espera: null });
    });
  });

  it("no corre si la 0048 sigue aplicada", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        `do $$ begin
           if to_regprocedure('public.registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])') is null then
             create function public.registrar_bonificacion_pedido(uuid, text, numeric, timestamptz, text, uuid[])
               returns jsonb language sql as 'select null::jsonb';
           end if;
         end $$`,
      );
      expect(await errorSql(c, REVERSA)).toMatch(/0048/);
      expect(await huella(c)).toMatchObject({ columna: true, espera: 72 });
    });
  });
});

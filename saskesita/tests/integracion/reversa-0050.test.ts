/**
 * B6 T9 · reversa-0050.sql deja la base como estaba antes de la 0050:
 * - suscribir_boletin vuelve a su definición de la 0024 (copia literal, R1), con
 *   sus permisos de entonces: la ejecutan anon, authenticated y service_role;
 * - quita baja_boletin, pendientes_aviso_privacidad, el índice
 *   suscriptores_baja_token_key y la columna suscriptores.baja_token;
 * - no toca las políticas de `suscriptores` (son de la 0045 §1b) ni sus filas.
 * Huella: md5 de pg_get_functiondef y permisos de las tres funciones, la columna,
 * los índices y las políticas de `suscriptores`. Reversa → H0; reversa otra vez →
 * H0; 0050 → H1; 0050 otra vez → H1; reversa → H0. Es la primera de la cadena
 * que se revierte: ninguna migración posterior la detiene, y la 0050 no deja
 * datos que la detengan. Corre DENTRO de una transacción que se deshace. Toma
 * candados sobre `suscriptores`, así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0050.test.ts
 */
import { readdirSync } from "node:fs";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

const A0024 = "0024_newsletter.sql";
const A0050 = "0050_privacidad_boletin_encendido.sql";

/** La que la 0050 redefine (vigente antes: la 0024) y las que crea. */
const REDEFINIDA = "suscribir_boletin(text)";
const NUEVAS = ["baja_boletin(uuid)", "pendientes_aviso_privacidad(boolean)"];
const nombreDe = (firma: string) => firma.slice(0, firma.indexOf("("));
const NOMBRES = [REDEFINIDA, ...NUEVAS].map(nombreDe);
/** Las políticas de la 0045 §1b: ni la 0050 ni su reversa las tocan. */
const POLITICAS = [
  "suscriptores_borra_administradora",
  "suscriptores_lee_administradora",
];
const INDICE = "suscriptores_baja_token_key";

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

/** La última migración anterior a la 0050 que define `nombre`. */
function ultimaAntesDe0050(nombre: string): string | undefined {
  return readdirSync(new URL("../../supabase/migrations/", import.meta.url))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0050")
    .sort()
    .filter((f) => definicion(nombre).test(leerSql(`supabase/migrations/${f}`)))
    .pop();
}

interface Funcion {
  firma: string;
  md5: string;
  acl: string;
  definer: boolean;
  config: string | null;
}
interface Huella {
  funciones: Funcion[];
  columna: { tipo: string; not_null: boolean; defecto: string | null } | null;
  indices: string[];
  politicas: string[];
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
       (select json_build_object('tipo', format_type(a.atttypid, a.atttypmod), 'not_null', a.attnotnull,
                                 'defecto', pg_get_expr(d.adbin, d.adrelid))
          from pg_attribute a
          left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
         where a.attrelid = 'public.suscriptores'::regclass and a.attname = 'baja_token'
           and not a.attisdropped) as columna,
       coalesce((select array_agg(indexname::text || ': ' || indexdef order by indexname::text collate "C")
                   from pg_indexes where schemaname = 'public' and tablename = 'suscriptores'), '{}') as indices,
       coalesce((select array_agg(policyname::text || ' ' || cmd || ' ' || array_to_string(roles, ',') || ' '
                                  || coalesce(qual, '') || ' ' || coalesce(with_check, '')
                                  order by policyname::text collate "C")
                   from pg_policies where schemaname = 'public' and tablename = 'suscriptores'), '{}') as politicas,
       public.version_esquema() as version`,
  );
  return { funciones, ...rows[0] };
}

const nombresDeIndices = (h: Huella) =>
  h.indices.map((i) => i.slice(0, i.indexOf(":")));
const nombresDePoliticas = (h: Huella) =>
  h.politicas.map((p) => p.slice(0, p.indexOf(" ")));

async function puede(c: Client, rol: string, firma: string): Promise<boolean> {
  const { rows } = await c.query<{ si: boolean }>(
    "select has_function_privilege($1, $2::regprocedure, 'execute') as si",
    [rol, `public.${firma}`],
  );
  return rows[0].si;
}

// Solo lee archivos: corre siempre, con o sin la base local y sin PRUEBA_ENCENDIDO.
describe("reversa-0050.sql · copia literal (R1)", () => {
  const REVERSA_SQL = leerSql("supabase/reversa/reversa-0050.sql");

  it("la definición vigente de suscribir_boletin antes de la 0050 (la 0024) es la que copia la reversa, literal", () => {
    expect(ultimaAntesDe0050("suscribir_boletin")).toBe(A0024);
    expect(REVERSA_SQL).toContain(
      sentencia(leerSql(`supabase/migrations/${A0024}`), "suscribir_boletin"),
    );
    // La 0050 redefine esa y crea estas 2: ni una más.
    const en0050 = [
      ...leerSql(`supabase/migrations/${A0050}`).matchAll(
        /create (?:or replace )?function public\.([a-z_0-9]+)\(/g,
      ),
    ].map((m) => m[1]);
    expect([...new Set(en0050)].sort()).toEqual([...NOMBRES].sort());
  });

  it("no toca políticas (son de la 0045 §1b) y tiene begin; y commit; en su propia línea", () => {
    expect(REVERSA_SQL).not.toMatch(/^\s*(create|drop|alter)\s+policy\b/im);
    expect(() => sinTransaccion(REVERSA_SQL)).not.toThrow();
    expect(REVERSA_SQL).toMatch(/^set local lock_timeout = '5s';$/m);
  });
});

describe.skipIf(!ACTIVA)("reversa-0050.sql", () => {
  const MIGRACION = sinTransaccion(leerSql(`supabase/migrations/${A0050}`));
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0050.sql"));

  it("reversa → H0; reversa otra vez → H0; 0050 → H1; 0050 otra vez → H1; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      const h1 = await huella(c);
      expect(h1.funciones.map((f) => f.firma).sort()).toEqual(
        [REDEFINIDA, ...NUEVAS].sort(),
      );
      expect(h1.columna).toEqual({
        tipo: "uuid",
        not_null: true,
        defecto: "gen_random_uuid()",
      });
      expect(nombresDeIndices(h1)).toContain(INDICE);
      expect(nombresDePoliticas(h1)).toEqual(POLITICAS);
      expect(h1.version).toBe(36);

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huella(c);
      expect(h0.funciones.map((f) => f.firma)).toEqual([REDEFINIDA]);
      expect(h0.columna).toBeNull();
      expect(nombresDeIndices(h0)).not.toContain(INDICE);
      // Lo demás de la tabla (su llave, el único del correo y las políticas de la 0045), igual.
      expect(h0.indices).toEqual(
        h1.indices.filter((i) => !i.startsWith(`${INDICE}:`)),
      );
      expect(h0.politicas).toEqual(h1.politicas);
      expect(h0.version).toBe(36);
      // suscribir_boletin: el cuerpo exacto de la 0024, security definer, search_path = public.
      const { rows } = await c.query<{ src: string }>(
        "select prosrc as src from pg_proc where oid = 'public.suscribir_boletin(text)'::regprocedure",
      );
      expect(rows[0].src).toBe(
        cuerpo(leerSql(`supabase/migrations/${A0024}`), "suscribir_boletin"),
      );
      expect(h0.funciones[0]).toMatchObject({
        definer: true,
        config: "{search_path=public}",
      });
      expect(h0.funciones[0].md5).not.toBe(
        h1.funciones.find((f) => f.firma === REDEFINIDA)!.md5,
      );
      // Los permisos de la 0024: el anónimo y la cliente la llaman (el pie viejo); el servidor también.
      for (const rol of ["anon", "authenticated", "service_role"])
        expect(await puede(c, rol, REDEFINIDA), rol).toBe(true);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h0);

      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(h1);
      // Con la 0050 otra vez: solo el servidor la llama.
      expect(await puede(c, "anon", REDEFINIDA)).toBe(false);
      expect(await puede(c, "authenticated", REDEFINIDA)).toBe(false);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(h0);
    });
  });

  it("las filas del boletín se quedan (sin su token) y el alta de la 0024 vuelve a servir al anónimo", async () => {
    await enTransaccion(async (c) => {
      const correo = `${MARCA}-reversa-0050@saskesita.test`;
      await c.query(
        "insert into public.suscriptores (email, activo) values ($1, false)",
        [correo],
      );
      expect(await errorSql(c, REVERSA)).toBeNull();
      const { rows } = await c.query<{ activo: boolean }>(
        "select activo from public.suscriptores where email = $1",
        [correo],
      );
      expect(rows).toEqual([{ activo: false }]);
      // Como el pie viejo: el anónimo se suscribe sin pasar por el servidor (y reactiva).
      await c.query("set local role anon");
      const { rows: alta } = await c.query<{ r: string }>(
        "select public.suscribir_boletin($1) as r",
        [`  ${correo.toUpperCase()} `],
      );
      await c.query("reset role");
      expect(alta).toEqual([{ r: "ok" }]);
      const { rows: despues } = await c.query<{ activo: boolean }>(
        "select activo from public.suscriptores where email = $1",
        [correo],
      );
      expect(despues).toEqual([{ activo: true }]);
      // Al volver a aplicar la 0050, cada fila recibe su token nuevo.
      expect(await errorSql(c, MIGRACION)).toBeNull();
      const { rows: tokens } = await c.query<{
        sin: number;
        repetidos: number;
      }>(
        `select count(*) filter (where baja_token is null)::int as sin,
                (count(*) - count(distinct baja_token))::int as repetidos
           from public.suscriptores`,
      );
      expect(tokens).toEqual([{ sin: 0, repetidos: 0 }]);
    });
  });

  it("la 0050 no aplica sin la 0049, sin _solo_servidor ni sin el boletín de la 0024 (tabla o función) (guardas)", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query(
        "alter function public.dar_plazo_nuevo_preventa(uuid, text, text) rename to dar_plazo_nuevo_preventa_x",
      );
      expect(await errorSql(c, MIGRACION)).toMatch(/Falta la 0049/);
    });
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      expect(await errorSql(c, REVERSA)).toBeNull();
      await c.query(
        "alter function public.suscribir_boletin(text) rename to suscribir_boletin_x",
      );
      expect(await errorSql(c, MIGRACION)).toMatch(/GUARDA_0050/);
    });
    // B7 T0, 10: las otras dos condiciones de las guardas.
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("alter function public._solo_servidor() rename to _solo_servidor_x");
      expect(await errorSql(c, MIGRACION)).toMatch(
        /Falta la 0049 \(dar_plazo_nuevo_preventa\) o _solo_servidor \(0036\)/,
      );
    });
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      expect(await errorSql(c, REVERSA)).toBeNull();
      await c.query("alter table public.suscriptores rename to suscriptores_x");
      expect(await errorSql(c, MIGRACION)).toMatch(/GUARDA_0050/);
    });
  });
});

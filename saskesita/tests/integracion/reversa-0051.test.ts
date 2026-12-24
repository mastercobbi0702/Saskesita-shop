/**
 * Parte 1 (0051) · reversa-0051.sql deja la base como estaba antes de la 0051. La 0051 trae el buscador del
 * panel (§1 a §3: tres funciones nuevas) y, desde la corrección de D3 (decisión del usuario del 2026-12-23),
 * «Enviados sin entregar» con una sola regla: §4 _enviados_sin_entregar() (la consulta que tenía la cola de
 * tareas_hoy, sin cambios), §5 enviados_sin_entregar_panel() (el filtro de Envíos) y §6 tareas_hoy, la de la
 * 0049 con esa cola leyendo §4. La reversa quita las cinco funciones y deja tareas_hoy como en la 0049 (copia
 * literal, con sus permisos); ni la 0051 ni la reversa tocan tablas, índices o políticas.
 * Huellas: la del buscador (md5 de pg_get_functiondef, permisos, security definer y configuración de las
 * tres, las políticas de pedidos y clientes y version_esquema()) y la de D3 (md5 de pg_get_functiondef y
 * permisos de tareas_hoy y de las dos nuevas). Reversa → H0; reversa otra vez → H0; 0051 → H1; 0051 otra
 * vez → H1; reversa → H0. Las guardas: sin la 0050 («Falta la 0050»), sin lo que usa o sobre otra
 * tareas_hoy (GUARDA_0051) no aplica.
 * Corre DENTRO de transacciones que se deshacen; quita, redefine y renombra funciones y renombra una columna
 * de pedidos (candado fuerte), así que esa parte corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0051.test.ts
 * La forma de los archivos solo los lee: corre siempre.
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";
const A0051 = "0051_buscador_panel.sql";
const FIRMAS = ["buscar_clientas_panel(text,integer)", "buscar_pedidos_panel(text,integer)", "pedidos_de_clienta_panel(uuid)"];
const NOMBRES = FIRMAS.map((f) => f.slice(0, f.indexOf("(")));
/** D3: las dos funciones nuevas de «Enviados sin entregar» y la que redefine. */
const FIRMAS_D3 = ["_enviados_sin_entregar()", "enviados_sin_entregar_panel()"];
const REDEFINIDA = "tareas_hoy()";

const M0049 = leerSql("supabase/migrations/0049_preventas_avisame.sql");

/** De `create or replace function public.tareas_hoy()` a su `grant` (la definición, su comentario y sus permisos). */
function bloqueTareasHoy(sql: string): string {
  const desde = sql.indexOf("create or replace function public.tareas_hoy()");
  const fin = "grant execute on function public.tareas_hoy() to authenticated;";
  const hasta = sql.indexOf(fin, desde);
  if (desde < 0 || hasta < 0) throw new Error("No está tareas_hoy");
  return sql.slice(desde, hasta + fin.length);
}

/** La cola enviados_sin_entregar dentro de tareas_hoy: de su comentario a la línea antes del `union all`. */
function rama(bloque: string): string {
  const desde = bloque.indexOf("    -- Enviados hace más de 20 días hábiles sin entregar");
  const hasta = bloque.indexOf("    union all", desde);
  if (desde < 0 || hasta < 0) throw new Error("No está la cola enviados_sin_entregar");
  return bloque.slice(desde, hasta);
}

const sinSangria = (s: string) =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

interface Funcion {
  firma: string;
  md5: string;
  acl: string;
  definer: boolean;
  config: string | null;
}
interface Huella {
  funciones: Funcion[];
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
    `select coalesce((select array_agg(tablename || '.' || policyname || ' ' || cmd || ' ' || array_to_string(roles, ',')
                                       || ' ' || coalesce(qual, '') || ' ' || coalesce(with_check, '')
                                       order by tablename::text collate "C", policyname::text collate "C")
                        from pg_policies where schemaname = 'public' and tablename in ('pedidos', 'clientes')), '{}')
              as politicas,
            public.version_esquema() as version`,
  );
  return { funciones, ...rows[0] };
}

type HuellaD3 = Record<string, { md5: string; acl: string } | null>;

/** D3: md5 de pg_get_functiondef y permisos de tareas_hoy y de las dos nuevas (null si no está). */
async function huellaD3(c: Client): Promise<HuellaD3> {
  const h: HuellaD3 = {};
  for (const f of [REDEFINIDA, ...FIRMAS_D3]) {
    const { rows } = await c.query<{ md5: string; acl: string }>(
      `select md5(pg_get_functiondef(p.oid)) as md5, coalesce(p.proacl::text, '') as acl
         from pg_proc p where p.oid = to_regprocedure($1)`,
      [`public.${f}`],
    );
    h[f] = rows[0] ?? null;
  }
  return h;
}

async function puede(c: Client, rol: string, firma: string): Promise<boolean> {
  const { rows } = await c.query<{ si: boolean }>("select has_function_privilege($1, $2::regprocedure, 'execute') as si", [
    rol,
    `public.${firma}`,
  ]);
  return rows[0].si;
}

// Solo lee archivos: corre siempre, con o sin la base local.
describe("reversa-0051.sql · forma", () => {
  const MIG = leerSql(`supabase/migrations/${A0051}`);
  const REV = leerSql("supabase/reversa/reversa-0051.sql");

  it("la 0051 crea las tres funciones del buscador y las dos de «Enviados sin entregar» y redefine tareas_hoy; la reversa quita las cinco, sin tocar políticas, con begin; y commit; en su propia línea", () => {
    const creadas = [...new Set([...MIG.matchAll(/create (?:or replace )?function public\.([a-z_0-9]+)\(/g)].map((m) => m[1]))];
    const nuevasD3 = FIRMAS_D3.map((f) => f.slice(0, f.indexOf("(")));
    expect(creadas.sort()).toEqual([...NOMBRES, ...nuevasD3, "tareas_hoy"].sort());
    const quitadas = [...REV.matchAll(/^drop function if exists public\.([a-z_0-9]+)\(([^)]*)\);$/gm)].map(
      (m) => `${m[1]}(${m[2].replace(/\s+/g, "")})`,
    );
    expect(quitadas.sort()).toEqual([...FIRMAS, ...FIRMAS_D3].sort());
    expect([...REV.matchAll(/create (?:or replace )?function public\.([a-z_0-9]+)\(/g)].map((m) => m[1])).toEqual([
      "tareas_hoy",
    ]);
    for (const sql of [MIG, REV]) {
      expect(sql).not.toMatch(/^\s*(create|drop|alter)\s+(policy|table|index)\b/im);
      expect(() => sinTransaccion(sql)).not.toThrow();
      expect(sql).toMatch(/^set local lock_timeout = '5s';$/m);
      expect(sql).toMatch(/^set local statement_timeout = '60s';$/m);
      expect(sql).toMatch(/^notify pgrst, 'reload schema';$/m);
    }
  });

  it("reversa-0051 trae la tareas_hoy de la 0049, literal", () => {
    expect(bloqueTareasHoy(REV)).toBe(bloqueTareasHoy(M0049));
  });

  it("la tareas_hoy de la 0051 es la de la 0049 con su cola enviados_sin_entregar leyendo la regla", () => {
    const de0049 = bloqueTareasHoy(M0049);
    const de0051 = bloqueTareasHoy(MIG);
    expect(rama(de0051)).toMatch(/from public\._enviados_sin_entregar\(\) s\n$/);
    expect(de0051.replace(rama(de0051), rama(de0049))).toBe(de0049);
  });

  it("_enviados_sin_entregar trae, línea por línea, el from y el where que tenía la cola", () => {
    const vieja = sinSangria(rama(bloqueTareasHoy(M0049)));
    const desdeFrom = vieja.findIndex((l) => l.startsWith("from public.pedidos pe"));
    const desde = MIG.indexOf("create or replace function public._enviados_sin_entregar()");
    const regla = sinSangria(MIG.slice(desde, MIG.indexOf("$$;", desde)));
    const formula = vieja.slice(desdeFrom);
    const i = regla.indexOf(formula[0]);
    expect(i).toBeGreaterThan(0);
    expect(regla.slice(i, i + formula.length)).toEqual(formula);
  });
});

describe.skipIf(!ACTIVA)("reversa-0051.sql", () => {
  const MIGRACION = sinTransaccion(leerSql(`supabase/migrations/${A0051}`));
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0051.sql"));

  it("reversa → H0; reversa otra vez → H0; 0051 → H1; 0051 otra vez → H1; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      const h1 = await huella(c);
      expect(h1.funciones.map((f) => f.firma)).toEqual(FIRMAS);
      for (const f of h1.funciones) expect(f.definer, f.firma).toBe(false);
      for (const firma of FIRMAS) {
        expect(await puede(c, "anon", firma), `anon ${firma}`).toBe(false);
        expect(await puede(c, "authenticated", firma), `authenticated ${firma}`).toBe(true);
        expect(await puede(c, "service_role", firma), `service_role ${firma}`).toBe(false);
      }
      expect(h1.version).toBe(36);

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huella(c);
      expect(h0.funciones).toEqual([]);
      expect(h0.politicas).toEqual(h1.politicas);
      expect(h0.version).toBe(36);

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

  it("D3: la reversa deja tareas_hoy como en la 0049 y quita las dos de «Enviados sin entregar»; ciclo H0/H1", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      expect(await errorSql(c, MIGRACION)).toBeNull(); // por si la pila no la tiene
      const h1 = await huellaD3(c);
      expect(Object.values(h1).every(Boolean)).toBe(true);
      expect(await puede(c, "anon", "_enviados_sin_entregar()")).toBe(false);
      expect(await puede(c, "authenticated", "_enviados_sin_entregar()")).toBe(false);
      expect(await puede(c, "service_role", "_enviados_sin_entregar()")).toBe(false);
      expect(await puede(c, "anon", "enviados_sin_entregar_panel()")).toBe(false);
      expect(await puede(c, "authenticated", "enviados_sin_entregar_panel()")).toBe(true);
      expect(await puede(c, "service_role", "enviados_sin_entregar_panel()")).toBe(false);

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huellaD3(c);
      expect(h0["_enviados_sin_entregar()"]).toBeNull();
      expect(h0["enviados_sin_entregar_panel()"]).toBeNull();
      // tareas_hoy, con el cuerpo de la 0049 y los mismos permisos.
      const { rows } = await c.query<{ src: string }>("select prosrc as src from pg_proc where oid = 'public.tareas_hoy()'::regprocedure");
      const de0049 = bloqueTareasHoy(M0049);
      expect(rows[0].src).toBe(de0049.slice(de0049.indexOf("$$") + 2, de0049.lastIndexOf("$$")));
      expect(h0[REDEFINIDA]?.acl).toBe(h1[REDEFINIDA]?.acl);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huellaD3(c)).toEqual(h0);
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huellaD3(c)).toEqual(h1);
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huellaD3(c)).toEqual(h1);
      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huellaD3(c)).toEqual(h0);
    });
  });

  it("la 0051 no aplica sin la 0050, sin lo que usa ni sobre otra tareas_hoy (guardas)", async () => {
    const intento = async (preparar: string, esperado: RegExp) =>
      enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query(preparar);
        expect(await errorSql(c, MIGRACION), preparar).toMatch(esperado);
      });
    await intento(
      "alter function public.pendientes_aviso_privacidad(boolean) rename to pendientes_aviso_privacidad_x",
      /Falta la 0050 \(pendientes_aviso_privacidad\): aplícala antes/,
    );
    await intento("alter function public.es_personal(public.rol_admin[]) rename to es_personal_x", /GUARDA_0051/);
    await intento("alter function public.es_administradora() rename to es_administradora_x", /GUARDA_0051/);
    // El diccionario unaccent y word_similarity (pg_trgm) son de supabase_admin: postgres no los puede
    // renombrar ni en una transacción que se deshace; esa parte de la guarda no se prueba aquí.
    await intento("alter table public.pedidos rename column eliminado_en to eliminado_en_x", /GUARDA_0051/);
    await intento(
      "alter function public._mas_dias_habiles(timestamptz, integer, boolean) rename to _mas_dias_habiles_x",
      /GUARDA_0051/,
    );
    await intento(
      "create or replace function public.tareas_hoy() returns jsonb language sql stable security definer set search_path = '' as $$ select '{}'::jsonb $$",
      /GUARDA_0051: tareas_hoy no es la de la 0049/,
    );
  });
});

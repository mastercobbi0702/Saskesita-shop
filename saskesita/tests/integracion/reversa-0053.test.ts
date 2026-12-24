/**
 * D3 · 0053 y su reversa. La 0053 saca la regla de «Enviados sin entregar» de tareas_hoy() a
 * _enviados_sin_entregar() (la misma consulta, sin cambios) y de tareas_hoy solo cambia esa cola;
 * reversa-0053.sql deja tareas_hoy como en la 0049 (copia literal, con sus permisos) y quita
 * _enviados_sin_entregar y enviados_sin_entregar_panel. Huella: md5 de pg_get_functiondef y permisos de
 * las tres. Reversa → H0; otra vez → H0; 0053 → H1; otra vez → H1; reversa → H0. El ciclo corre DENTRO de
 * una transacción que se deshace y redefine tareas_hoy, así que corre SOLO:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0053.test.ts
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

const M0049 = leerSql("supabase/migrations/0049_preventas_avisame.sql");
const M0053 = leerSql("supabase/migrations/0053_enviados_sin_entregar.sql");
const R0053 = leerSql("supabase/reversa/reversa-0053.sql");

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

describe("0053 · la regla, la misma; tareas_hoy, igual salvo esa cola (sin base)", () => {
  it("reversa-0053 trae la tareas_hoy de la 0049, literal", () => {
    expect(bloqueTareasHoy(R0053)).toBe(bloqueTareasHoy(M0049));
  });

  it("la tareas_hoy de la 0053 es la de la 0049 con su cola enviados_sin_entregar leyendo la regla", () => {
    const de0049 = bloqueTareasHoy(M0049);
    const de0053 = bloqueTareasHoy(M0053);
    expect(rama(de0053)).toMatch(/from public\._enviados_sin_entregar\(\) s\n$/);
    expect(de0053.replace(rama(de0053), rama(de0049))).toBe(de0049);
  });

  it("_enviados_sin_entregar trae, línea por línea, el from y el where que tenía la cola", () => {
    const vieja = sinSangria(rama(bloqueTareasHoy(M0049)));
    const desdeFrom = vieja.findIndex((l) => l.startsWith("from public.pedidos pe"));
    const desde = M0053.indexOf("create or replace function public._enviados_sin_entregar()");
    const regla = sinSangria(M0053.slice(desde, M0053.indexOf("$$;", desde)));
    const formula = vieja.slice(desdeFrom);
    const i = regla.indexOf(formula[0]);
    expect(i).toBeGreaterThan(0);
    expect(regla.slice(i, i + formula.length)).toEqual(formula);
  });
});

const FIRMAS = ["tareas_hoy()", "_enviados_sin_entregar()", "enviados_sin_entregar_panel()"];

type Huella = Record<string, { md5: string; acl: string } | null>;

async function huella(c: Client): Promise<Huella> {
  const h: Huella = {};
  for (const f of FIRMAS) {
    const { rows } = await c.query<{ md5: string; acl: string }>(
      `select md5(pg_get_functiondef(p.oid)) as md5, coalesce(p.proacl::text, '') as acl
         from pg_proc p where p.oid = to_regprocedure($1)`,
      [`public.${f}`],
    );
    h[f] = rows[0] ?? null;
  }
  return h;
}

describe.skipIf(!ACTIVA)("reversa-0053.sql", () => {
  const MIGRACION = sinTransaccion(M0053);
  const REVERSA = sinTransaccion(R0053);

  it("reversa → H0; reversa otra vez → H0; 0053 → H1; 0053 otra vez → H1; reversa → H0", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, MIGRACION)).toBeNull(); // por si la pila no la tiene
      const h1 = await huella(c);
      expect(Object.values(h1).every(Boolean)).toBe(true);

      expect(await errorSql(c, REVERSA)).toBeNull();
      const h0 = await huella(c);
      expect(h0["_enviados_sin_entregar()"]).toBeNull();
      expect(h0["enviados_sin_entregar_panel()"]).toBeNull();
      // tareas_hoy, con el cuerpo de la 0049 y los mismos permisos.
      const { rows } = await c.query<{ src: string }>("select prosrc as src from pg_proc where oid = 'public.tareas_hoy()'::regprocedure");
      const de0049 = bloqueTareasHoy(M0049);
      expect(rows[0].src).toBe(de0049.slice(de0049.indexOf("$$") + 2, de0049.lastIndexOf("$$")));
      expect(h0["tareas_hoy()"]?.acl).toBe(h1["tareas_hoy()"]?.acl);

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

  it("la 0053 no se aplica sobre otra tareas_hoy que no sea la de la 0049 (guarda)", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        "create or replace function public.tareas_hoy() returns jsonb language sql stable security definer set search_path = '' as $$ select '{}'::jsonb $$",
      );
      expect(await errorSql(c, MIGRACION)).toMatch(/GUARDA_0053: tareas_hoy no es la de la 0049/);
    });
  });
});

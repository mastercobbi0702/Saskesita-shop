/**
 * B2 T14 · reversa-0046.sql regresa las 7 funciones que la 0046 redefine a su
 * definición vigente de antes (copia literal de la 0040, la 0034 y la 0036, con
 * los mismos permisos) y quita lo que la 0046 creó: saldo_consumos,
 * _reponer_saldo_usado, _asignar_saldo_usado y el trigger del país de origen.
 * La 0046 se puede volver a aplicar (dos veces) y deja todo igual. La reversa
 * no corre si la 0047 sigue aplicada: con la 0047 en la pila, cada caso corre
 * antes reversa-0047.sql, como lo hace el script de la cadena (de la 0050 hacia
 * atrás). Corre las reversas y la migración DENTRO de una transacción que se
 * deshace. Toma candados fuertes (pedidos, productos y saldos), así que corre
 * SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0046.test.ts
 */
import { readdirSync } from "node:fs";
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";
import { sin0047 } from "../helpers/reversas";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

/** Las 7 que la 0046 redefine y la migración donde estaba su definición vigente (R1). */
const REDEFINIDAS = [
  {
    firma:
      "_aplicar_eleccion(uuid,text,text,text,text,text,timestamp with time zone)",
    archivo: "0036_pedido_confiable.sql",
  },
  {
    firma: "_caida_total(uuid,text,text)",
    archivo: "0036_pedido_confiable.sql",
  },
  {
    firma: "_cancelar_pedido_interno(uuid,text,text)",
    archivo: "0036_pedido_confiable.sql",
  },
  { firma: "_emitir_credito(uuid)", archivo: "0036_pedido_confiable.sql" },
  { firma: "crear_pedido(jsonb)", archivo: "0040_preventas_de_primera.sql" },
  { firma: "mantenimiento_diario()", archivo: "0036_pedido_confiable.sql" },
  {
    firma: "reponer_credito_pedido(uuid)",
    archivo: "0034_endurecimiento_auditoria.sql",
  },
];
/** Las que la 0046 crea. */
const NUEVAS = [
  "_asignar_saldo_usado(uuid,numeric)",
  "_productos_pais_activo()",
  "_reponer_saldo_usado(uuid,uuid,numeric)",
];
const NOMBRES = [...REDEFINIDAS.map((r) => r.firma), ...NUEVAS].map((f) =>
  f.slice(0, f.indexOf("(")),
);

const nombreDe = (firma: string) => firma.slice(0, firma.indexOf("("));
const definicion = (nombre: string) =>
  new RegExp(`create (or replace )?function public\\.${nombre}\\(`, "g");

/** El cuerpo (lo que Postgres guarda en prosrc) de la ÚLTIMA definición de `nombre` en `sql`. */
function cuerpo(sql: string, nombre: string): string {
  const todas = [...sql.matchAll(definicion(nombre))];
  if (todas.length === 0) throw new Error(`No hay definición de ${nombre}`);
  const desde = sql.indexOf("$$", todas[todas.length - 1].index) + 2;
  return sql.slice(desde, sql.indexOf("$$", desde));
}

/** La última migración anterior a la 0046 que define `nombre`. */
function ultimaAntesDe0046(nombre: string): string | undefined {
  return readdirSync(new URL("../../supabase/migrations/", import.meta.url))
    .filter((f) => /^\d{4}_.*\.sql$/.test(f) && f < "0046")
    .sort()
    .filter((f) => definicion(nombre).test(leerSql(`supabase/migrations/${f}`)))
    .pop();
}

async function huella(c: Client) {
  const funciones = (
    await c.query<{
      firma: string;
      md5: string;
      acl: string;
      definer: boolean;
      config: string;
    }>(
      `select p.oid::regprocedure::text as firma, md5(p.prosrc) as md5, p.proacl::text as acl,
              p.prosecdef as definer, p.proconfig::text as config
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)
        order by 1`,
      [NOMBRES],
    )
  ).rows;
  const { rows } = await c.query<{
    tabla: boolean;
    trigger: boolean;
    version: number;
  }>(
    `select to_regclass('public.saldo_consumos') is not null as tabla,
            exists (select 1 from pg_trigger where tgrelid = 'public.productos'::regclass
                      and tgname = 'trg_productos_pais_activo' and not tgisinternal) as trigger,
            public.version_esquema() as version`,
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

describe.skipIf(!ACTIVA)("reversa-0046.sql", () => {
  const MIGRACION = sinTransaccion(
    leerSql("supabase/migrations/0046_checkout_precios_saldo.sql"),
  );
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0046.sql"));

  it("la definición vigente de cada función redefinida es la que dice la reversa (R1)", () => {
    for (const r of REDEFINIDAS)
      expect(ultimaAntesDe0046(nombreDe(r.firma)), r.firma).toBe(r.archivo);
  });

  it("regresa las 7 funciones de antes, quita lo nuevo, y la 0046 vuelve a dejar todo igual", async () => {
    await enTransaccion(async (c) => {
      await sin0047(c);
      const con0046 = await huella(c);
      expect(con0046).toMatchObject({
        tabla: true,
        trigger: true,
        version: 36,
      });
      expect(con0046.funciones.map((f) => f.firma).sort()).toEqual(
        [...REDEFINIDAS.map((r) => r.firma), ...NUEVAS].sort(),
      );

      expect(await errorSql(c, REVERSA)).toBeNull();
      const sin0046 = await huella(c);
      expect(sin0046).toMatchObject({
        tabla: false,
        trigger: false,
        version: 36,
      });
      expect(sin0046.funciones.map((f) => f.firma)).toEqual(
        REDEFINIDAS.map((r) => r.firma),
      );
      for (const r of REDEFINIDAS) {
        const antes = cuerpo(
          leerSql(`supabase/migrations/${r.archivo}`),
          nombreDe(r.firma),
        );
        expect(await prosrc(c, r.firma), r.firma).toBe(antes);
      }
      // Mismos permisos, security definer y search_path que con la 0046 (que no los cambió).
      const sinMd5 = (h: typeof con0046) =>
        h.funciones
          .filter((f) => !NUEVAS.includes(f.firma))
          .map(({ md5: _md5, ...resto }) => resto);
      expect(sinMd5(sin0046)).toEqual(sinMd5(con0046));

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(sin0046);

      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(con0046);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(sin0046);
    });
  });

  it("no corre si la 0047 sigue aplicada", async () => {
    await enTransaccion(async (c) => {
      // Con la 0047 en la pila ya está; si no, se simula.
      await c.query(
        `do $$ begin
           if to_regprocedure('public._pago_sin_subida(uuid)') is null then
             create function public._pago_sin_subida(uuid) returns boolean language sql as 'select true';
           end if;
         end $$`,
      );
      expect(await errorSql(c, REVERSA)).toMatch(/0047/);
      expect(await huella(c)).toMatchObject({ tabla: true, trigger: true });
    });
  });
});

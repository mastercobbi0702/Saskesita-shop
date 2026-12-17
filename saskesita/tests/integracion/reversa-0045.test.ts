/**
 * B1 T1 y T12 · reversa-0045.sql regresa las políticas de antes de la 0045 y
 * quita el trigger de «Mis direcciones» (§3); la 0045 se puede volver a aplicar
 * (dos veces) y deja todo igual. Corre la reversa y la
 * migración DENTRO de una transacción que se deshace. Toma candados fuertes
 * (políticas de unas 25 tablas y de storage.objects), así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/reversa-0045.test.ts
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { leerSql, sinTransaccion } from "../helpers/encendido-bd";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

/** Políticas de escritura que todavía usan es_admin() (la 0045 las deja en cero). */
const INVARIANTE = `select policyname from pg_policies
  where schemaname in ('public','storage') and cmd <> 'SELECT'
    and (coalesce(qual,'') ~ 'es_admin\\(\\)' or coalesce(with_check,'') ~ 'es_admin\\(\\)')
  order by 1`;

/** Las 19 que eran FOR ALL / escritura con es_admin() antes de la 0045 (0005, 0009, 0024 y 0038). */
const DE_ANTES = [
  "categorias_admin_all",
  "clientes_admin_all",
  "cuenta_puntos_admin_all",
  "cupones_admin_all",
  "direcciones_admin_all",
  "fabricantes_admin_all",
  "franquicias_admin_all",
  "inventario_admin_all",
  "membresias_admin_all",
  "movimientos_puntos_admin_all",
  "pedidos_admin_all",
  "productos_admin_all",
  "productos_img_admin_delete",
  "productos_img_admin_insert",
  "productos_img_admin_update",
  "promociones_admin_all",
  "reglas_descuento_admin_all",
  "suscriptores_admin_all",
  "variantes_admin_all",
];

async function huella(c: Client) {
  const politicas = (
    await c.query(
      `select schemaname, tablename, policyname, cmd, roles::text, qual, with_check
         from pg_policies where schemaname in ('public','storage') order by 1, 2, 3`,
    )
  ).rows;
  const permisos = (await c.query(`select relacl::text from pg_class where oid = 'public.suscriptores'::regclass`))
    .rows[0].relacl as string;
  return { politicas, permisos, direcciones: await guardaDirecciones(c) };
}

/** §3: ¿existen la función y el trigger que guardan el domicilio de cada compra con cuenta? */
async function guardaDirecciones(c: Client) {
  const { rows } = await c.query<{ funcion: boolean; trigger: boolean }>(
    `select to_regprocedure('public._pedidos_guardar_direccion()') is not null as funcion,
            exists (select 1 from pg_trigger where tgrelid = 'public.pedidos'::regclass
                      and tgname = 'trg_pedidos_guardar_direccion' and not tgisinternal) as trigger`,
  );
  return rows[0];
}

async function nombres(c: Client, sql: string): Promise<string[]> {
  return (await c.query<{ policyname: string }>(sql)).rows.map((r) => r.policyname);
}

describe.skipIf(!ACTIVA)("0045 §1 y §3 y reversa-0045.sql", () => {
  const MIGRACION = sinTransaccion(leerSql("supabase/migrations/0045_acceso_y_seguridad.sql"));
  const REVERSA = sinTransaccion(leerSql("supabase/reversa/reversa-0045.sql"));

  it("la reversa regresa las políticas de antes y la 0045 las vuelve a dejar igual", async () => {
    await enTransaccion(async (c) => {
      const con0045 = await huella(c);
      expect(await nombres(c, INVARIANTE)).toEqual([]);
      expect(con0045.direcciones).toEqual({ funcion: true, trigger: true });

      expect(await errorSql(c, REVERSA)).toBeNull();
      const sin0045 = await huella(c);
      expect(await nombres(c, INVARIANTE)).toEqual(DE_ANTES);
      expect(
        await nombres(
          c,
          `select policyname from pg_policies where schemaname = 'public'
             and (policyname = 'pedidos_update_personal' or tablename = 'suscriptores'
                  or (policyname like '%\\_escribe\\_administradora' and tablename <> 'configuracion'))
           order by 1`,
        ),
      ).toEqual(["suscriptores_admin_all"]);
      expect(sin0045.permisos).toContain("anon=arwdDxtm/postgres");
      expect(sin0045.permisos).toContain("authenticated=arwdDxtm/postgres");
      expect(sin0045.direcciones).toEqual({ funcion: false, trigger: false });

      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await errorSql(c, MIGRACION)).toBeNull();
      expect(await huella(c)).toEqual(con0045);

      expect(await errorSql(c, REVERSA)).toBeNull();
      expect(await huella(c)).toEqual(sin0045);
    });
  });
});

/**
 * B2 T9 · A/H13 (T&C 3.5: «Cada ficha indica el país de origen del producto»).
 *
 * Con la tienda encendida, `trg_productos_pais_activo` (0046) no deja que exista
 * un producto activo sin país de origen: ni al crearlo, ni al pasarlo a activo, ni
 * al borrarle el país. Lo demás sigue igual: un borrador sin país se guarda, a uno
 * activo con país se le cambia el precio y cancelar una preventa (que la deja
 * inactiva) no se traba aunque no tenga país. Con la tienda apagada no se exige
 * (compatibilidad con los productos de hoy; la compuerta `productos_sin_pais` del
 * encendido pide completarlos antes).
 *
 * Escribe como la administradora (desde la 0045 solo ella escribe `productos`),
 * dentro de `enTransaccion`, que se deshace. Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

async function tienda(c: Client, activo: boolean) {
  await c.query(
    "update public.configuracion set valor = jsonb_set(valor, '{activo}', to_jsonb($1::boolean)) where clave = 'pedido_confiable'",
    [activo],
  );
}

describe.skipIf(!HAY_DB)("0046 · país de origen obligatorio en productos activos (A/H13)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin();
  }, 60_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 60_000);

  /** Corre `sql` como la administradora; devuelve el mensaje de error o null. */
  async function comoJefa(c: Client, sql: string, params: unknown[] = []): Promise<string | null> {
    await comoUsuario(c, jefa.userId);
    try {
      return await errorSql(c, sql, params);
    } finally {
      await comoPostgres(c);
    }
  }

  /** Inserta un producto como la administradora; devuelve su id y el error (null si se creó). */
  async function nuevo(
    c: Client,
    o: { estado: "activo" | "borrador" | "inactivo"; pais: string | null; preventa?: boolean },
  ): Promise<{ id: string; error: string | null }> {
    const id = randomUUID();
    const error = await comoJefa(
      c,
      `insert into public.productos (id, nombre, slug, precio_base, estado, pais_origen,
                                     es_preventa, anticipo_pct, fecha_estimada_llegada)
       values ($1, $2, $3, 300, $4::public.estado_producto, $5, $6,
               case when $6 then 50 end, case when $6 then current_date + 60 end)`,
      [id, `${MARCA} País ${id.slice(0, 8)}`, `${MARCA}-pais-${id.slice(0, 8)}`, o.estado, o.pais, o.preventa ?? false],
    );
    return { id, error };
  }

  const estadoDe = async (c: Client, id: string) =>
    (await c.query<{ estado: string }>("select estado from public.productos where id = $1", [id])).rows[0]?.estado;

  it("con la tienda encendida no se crea activo sin país", async () => {
    await enTransaccion(async (c) => {
      await tienda(c, true);
      expect((await nuevo(c, { estado: "activo", pais: null })).error).toBe("PAIS_ORIGEN_REQUERIDO");
      // El trigger va antes que el CHECK de longitud: el código es el mismo.
      expect((await nuevo(c, { estado: "activo", pais: "  " })).error).toBe("PAIS_ORIGEN_REQUERIDO");
      expect((await nuevo(c, { estado: "activo", pais: "Japón" })).error).toBeNull();
    });
  });

  it("con la tienda encendida no pasa a activo sin país ni se le borra el país a uno activo", async () => {
    await enTransaccion(async (c) => {
      await tienda(c, true);
      const borrador = await nuevo(c, { estado: "borrador", pais: null });
      expect(borrador.error).toBeNull();
      expect(await comoJefa(c, "update public.productos set estado = 'activo' where id = $1", [borrador.id])).toBe(
        "PAIS_ORIGEN_REQUERIDO",
      );
      expect(await estadoDe(c, borrador.id)).toBe("borrador");

      const activo = await nuevo(c, { estado: "activo", pais: "Japón" });
      expect(activo.error).toBeNull();
      for (const pais of ["", null]) {
        expect(
          await comoJefa(c, "update public.productos set pais_origen = $2 where id = $1", [activo.id, pais]),
          `pais_origen = ${JSON.stringify(pais)}`,
        ).toBe("PAIS_ORIGEN_REQUERIDO");
      }
      const { rows } = await c.query<{ pais: string }>("select pais_origen as pais from public.productos where id = $1", [
        activo.id,
      ]);
      expect(rows[0].pais).toBe("Japón");
    });
  });

  it("con la tienda encendida: borrador sin país, precio de uno con país, despublicar y cancelar la preventa sí", async () => {
    await enTransaccion(async (c) => {
      // Productos de antes de encender, activos y sin país.
      const viejo = await nuevo(c, { estado: "activo", pais: null });
      const preventa = await nuevo(c, { estado: "activo", pais: null, preventa: true });
      expect([viejo.error, preventa.error]).toEqual([null, null]);
      await tienda(c, true);

      expect((await nuevo(c, { estado: "borrador", pais: null })).error).toBeNull();
      const conPais = await nuevo(c, { estado: "activo", pais: "China" });
      expect(await comoJefa(c, "update public.productos set precio_base = 450 where id = $1", [conPais.id])).toBeNull();

      // Despublicar uno sin país no se traba.
      expect(await comoJefa(c, "update public.productos set estado = 'inactivo' where id = $1", [viejo.id])).toBeNull();
      expect(await estadoDe(c, viejo.id)).toBe("inactivo");

      // cancelar_preventa_producto (0040) lo deja inactivo.
      expect(
        await comoJefa(c, "select public.cancelar_preventa_producto($1, 'El proveedor ya no la fabrica')", [preventa.id]),
      ).toBeNull();
      expect(await estadoDe(c, preventa.id)).toBe("inactivo");
    });
  });

  it("con la tienda apagada todo pasa", async () => {
    await enTransaccion(async (c) => {
      await tienda(c, false);
      expect((await nuevo(c, { estado: "activo", pais: null })).error).toBeNull();
      const borrador = await nuevo(c, { estado: "borrador", pais: null });
      expect(await comoJefa(c, "update public.productos set estado = 'activo' where id = $1", [borrador.id])).toBeNull();
      const activo = await nuevo(c, { estado: "activo", pais: "Japón" });
      expect(await comoJefa(c, "update public.productos set pais_origen = null where id = $1", [activo.id])).toBeNull();
    });
  });

  it("_productos_pais_activo() no la ejecuta ningún rol de la API", async () => {
    await enTransaccion(async (c) => {
      const { rows } = await c.query<{ rol: string; puede: boolean }>(
        `select r as rol, has_function_privilege(r, 'public._productos_pais_activo()', 'execute') as puede
           from unnest(array['anon', 'authenticated', 'service_role']) r`,
      );
      expect(rows).toEqual([
        { rol: "anon", puede: false },
        { rol: "authenticated", puede: false },
        { rol: "service_role", puede: false },
      ]);
    });
  });
});

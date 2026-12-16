/**
 * Fase 5 · esquema (spec preventas §1): columnas nuevas, CHECK de cupo y límite,
 * fecha obligatoria en preventa (NOT VALID hasta el cierre) y `saltado_en`.
 * Se SALTA sin Supabase local.
 */
import { afterAll, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { crearPreventaProducto } from "../helpers/fila";
import { limpiarTodo } from "../helpers/siembra";

describe.skipIf(!credencialesPresentes())("Fase 5 · esquema de preventas", () => {
  afterAll(async () => {
    await limpiarTodo();
  });

  it("productos y pedido_items traen las columnas nuevas", async () => {
    const cols = await consultaPg<{ t: string; c: string; tipo: string }>(
      `select table_name as t, column_name as c, data_type as tipo
         from information_schema.columns
        where table_schema = 'public'
          and (table_name, column_name) in (('productos','preventa_cierre_en'), ('productos','preventa_cupo'),
                                            ('productos','preventa_limite_por_persona'), ('productos','preventa_cancelada_en'),
                                            ('pedido_items','saltado_en'))
        order by 1, 2`,
    );
    expect(cols.map((x) => `${x.t}.${x.c}:${x.tipo}`)).toEqual([
      "pedido_items.saltado_en:timestamp with time zone",
      "productos.preventa_cancelada_en:timestamp with time zone",
      "productos.preventa_cierre_en:timestamp with time zone",
      "productos.preventa_cupo:integer",
      "productos.preventa_limite_por_persona:integer",
    ]);
  });

  it("cupo y límite deben ser mayores que 0; la preventa exige fecha", async () => {
    const p = await crearPreventaProducto();
    await enTransaccion(async (c) => {
      expect(await errorSql(c, "update public.productos set preventa_cupo = 0 where id = $1", [p.productoId])).toMatch(
        /chk_productos_preventa_cupo/,
      );
      expect(
        await errorSql(c, "update public.productos set preventa_limite_por_persona = 0 where id = $1", [p.productoId]),
      ).toMatch(/chk_productos_preventa_limite/);
      expect(
        await errorSql(c, "update public.productos set fecha_estimada_llegada = null where id = $1", [p.productoId]),
      ).toMatch(/chk_productos_preventa_fecha/);
    });
  });

  it("el índice de la fila existe", async () => {
    const [r] = await consultaPg<{ n: number }>(
      "select count(*)::int as n from pg_indexes where schemaname = 'public' and indexname = 'idx_items_preventa_variante'",
    );
    expect(r.n).toBe(1);
  });
});

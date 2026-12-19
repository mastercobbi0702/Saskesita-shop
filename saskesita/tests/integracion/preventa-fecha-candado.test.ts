/**
 * B5 T2 · B/PV-02 en la BD (T&C 6.1): con pedidos por llegar, la fecha estimada
 * de una preventa solo se mueve con «Cambiar fecha y avisar»
 * (`cambiar_fecha_estimada`), que les manda el correo a las clientas.
 *
 * `trg_productos_fecha_con_pedidos` (0049 §PV-02) es `security invoker`: bloquea
 * el `update` directo de la sesión del panel (`authenticated`) y deja pasar las
 * RPC `security definer`, `service_role` y `postgres` (las ayudas de prueba).
 * Los pedidos se crean y se cometen con la MARCA; los cambios a la fecha corren
 * dentro de `enTransaccion`, que se deshace. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { comoPostgres, comoServicio, comoUsuario, enTransaccion, errorSql } from "../helpers/pedido-confiable";
import { crearPreventa, fechaCentro, preventaVerificada, type PedidoPreventa } from "../helpers/preventas";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const MOVER = "update public.productos set fecha_estimada_llegada = $2::date where id = $1";

describe.skipIf(!credencialesPresentes())("0049 · PV-02: la fecha con pedidos por llegar solo se mueve avisando", () => {
  let jefa: UsuarioPrueba;
  /** Preventa con un pedido en preventa_anticipo, sin llegada. */
  let conAnticipo: PedidoPreventa;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    conAnticipo = await preventaVerificada(jefa, [{ precio: 400, preventa: true }]);
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Corre `sql` como la administradora (authenticated); devuelve el error o null. */
  async function comoJefa(c: Client, sql: string, params: unknown[] = []): Promise<string | null> {
    await comoUsuario(c, jefa.userId);
    try {
      return await errorSql(c, sql, params);
    } finally {
      await comoPostgres(c);
    }
  }

  const fechaDe = async (c: Client, productoId: string) =>
    (
      await c.query<{ f: string | null }>(
        "select fecha_estimada_llegada::text as f from public.productos where id = $1",
        [productoId],
      )
    ).rows[0].f;

  const estadoDe = async (c: Client, pedidoId: string) =>
    (await c.query<{ e: string }>("select estado::text as e from public.pedidos where id = $1", [pedidoId])).rows[0].e;

  it("con un pedido en preventa_anticipo, la administradora no mueve la fecha a mano; lo demás sí lo guarda", async () => {
    const producto = conAnticipo.productoIds[0];
    await enTransaccion(async (c) => {
      expect(await estadoDe(c, conAnticipo.id)).toBe("preventa_anticipo");
      const antes = await fechaDe(c, producto);

      expect(await comoJefa(c, MOVER, [producto, fechaCentro(90)])).toBe("FECHA_CON_PEDIDOS");
      expect(await fechaDe(c, producto)).toBe(antes);

      // El editor manda la fecha de siempre junto con lo demás: eso no es mover la fecha.
      expect(
        await comoJefa(
          c,
          "update public.productos set nombre = nombre || ' (editado)', fecha_estimada_llegada = $2::date where id = $1",
          [producto, antes],
        ),
      ).toBeNull();
      // Quitarle la fecha (el editor manda null al quitarle la preventa) también es moverla.
      expect(
        await comoJefa(
          c,
          "update public.productos set es_preventa = false, anticipo_pct = null, fecha_estimada_llegada = null where id = $1",
          [producto],
        ),
      ).toBe("FECHA_CON_PEDIDOS");
    });
  });

  it("«Cambiar fecha y avisar» (security definer) sí la mueve y encola el aviso de la nueva fecha", async () => {
    const producto = conAnticipo.productoIds[0];
    const nueva = fechaCentro(120);
    await enTransaccion(async (c) => {
      await comoUsuario(c, jefa.userId);
      const { rows } = await c.query<{ r: { ok: boolean; avisadas: number } }>(
        "select public.cambiar_fecha_estimada($1, $2::date, $3) as r",
        [producto, nueva, "El proveedor movió el envío"],
      );
      await comoPostgres(c);
      expect(rows[0].r).toMatchObject({ ok: true, avisadas: 1 });
      expect(await fechaDe(c, producto)).toBe(nueva);

      const avisos = await c.query<{ tipo: string; clave: string }>(
        "select tipo, clave_idem as clave from public.avisos where pedido_id = $1 and tipo = 'preventa_nueva_fecha'",
        [conAnticipo.id],
      );
      expect(avisos.rows).toEqual([
        { tipo: "preventa_nueva_fecha", clave: `fecha:${conAnticipo.id}:${producto}:${nueva}` },
      ]);
    });
  });

  it("sin pedidos por llegar (sin pedidos, renglón ya llegado o cancelado) la administradora la edita libre", async () => {
    const sinPedidos = await crearVariante({ precio: 300, esPreventa: true });
    const llegado = await preventaVerificada(jefa, [{ precio: 350, preventa: true }]);
    const cancelado = await preventaVerificada(jefa, [{ precio: 360, preventa: true }]);

    await enTransaccion(async (c) => {
      expect(await comoJefa(c, MOVER, [sinPedidos.productoId, fechaCentro(91)])).toBeNull();
      expect(await fechaDe(c, sinPedidos.productoId)).toBe(fechaCentro(91));

      await c.query("update public.pedido_items set llegada_registrada_en = now() where id = $1", [llegado.itemIds[0]]);
      expect(await comoJefa(c, MOVER, [llegado.productoIds[0], fechaCentro(92)])).toBeNull();
      expect(await fechaDe(c, llegado.productoIds[0])).toBe(fechaCentro(92));

      await c.query(
        "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'proveedor' where id = $1",
        [cancelado.itemIds[0]],
      );
      expect(await comoJefa(c, MOVER, [cancelado.productoIds[0], fechaCentro(93)])).toBeNull();
      expect(await fechaDe(c, cancelado.productoIds[0])).toBe(fechaCentro(93));
    });
  });

  it("con un pedido en pendiente_pago (misma lista de estados que los correos) también se bloquea", async () => {
    const sinPagar = await crearPreventa([{ precio: 420, preventa: true }]);
    await enTransaccion(async (c) => {
      expect(await estadoDe(c, sinPagar.id)).toBe("pendiente_pago");
      const antes = await fechaDe(c, sinPagar.productoIds[0]);
      expect(await comoJefa(c, MOVER, [sinPagar.productoIds[0], fechaCentro(94)])).toBe("FECHA_CON_PEDIDOS");
      expect(await fechaDe(c, sinPagar.productoIds[0])).toBe(antes);
    });
  });

  it("service_role y postgres (scripts y ayudas de prueba) sí la mueven", async () => {
    const producto = conAnticipo.productoIds[0];
    await enTransaccion(async (c) => {
      await comoServicio(c);
      expect(await errorSql(c, MOVER, [producto, fechaCentro(95)])).toBeNull();
      await comoPostgres(c);
      expect(await fechaDe(c, producto)).toBe(fechaCentro(95));

      expect(await errorSql(c, MOVER, [producto, fechaCentro(96)])).toBeNull();
      expect(await fechaDe(c, producto)).toBe(fechaCentro(96));
    });
  });
});

/**
 * Fase 6 · ventas_por_mes() contra la Supabase LOCAL: un pedido aprobado suma
 * al mes en curso como «existencia»; solo la administradora la ve. La siembra
 * vive en una transacción REPEATABLE READ que se deshace. Se SALTA sin Supabase.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { crearPedidoSql } from "../helpers/pedido-y-pago";
import { crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

interface Fila {
  mes: string;
  tipo: string;
  pedidos: number;
  piezas: number;
  monto: number | string;
}

async function ventas(c: Client, userId: string): Promise<Fila[]> {
  await comoUsuario(c, userId);
  const { rows } = await c.query<{ r: Fila[] }>("select public.ventas_por_mes(12) as r");
  await comoPostgres(c);
  return rows[0].r;
}

describe.skipIf(!HAY_DB)("ventas_por_mes() (fase 6)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
  }, 60_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("un pedido que pasa a pagado suma al mes en curso como existencia", async () => {
    const v = await crearVariante({ precio: 375, stock: 5 });
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const { rows: m } = await c.query<{ mes: string }>(
        "select to_char(now() at time zone 'America/Mexico_City', 'YYYY-MM') as mes",
      );
      const actual = (f: Fila[]) => f.find((x) => x.mes === m[0].mes && x.tipo === "existencia");
      const antes = actual(await ventas(c, jefa.userId));

      const r = await crearPedidoSql(c, {
        ...payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }]),
        acepta_terminos: true,
        acepta_privacidad: true,
      });
      const { rows } = await c.query<{ pago_id: string; monto: string }>(
        `select pg.id as pago_id, pg.monto from public.pagos pg join public.pedidos pe on pe.id = pg.pedido_id
          where pe.numero = $1 order by pg.creado_en limit 1`,
        [r.numero],
      );
      const { rows: comp } = await c.query<{ id: string }>(
        `insert into public.comprobantes (pago_id, archivo_url, origen, nota)
         values ($1, $2, 'panel', 'prueba fase 6') returning id`,
        [rows[0].pago_id, `${MARCA}/panel/${rows[0].pago_id}.png`],
      );
      await comoUsuario(c, jefa.userId);
      await c.query("select public.aprobar_revision($1, array[$2]::uuid[], $3, null)", [
        rows[0].pago_id,
        comp[0].id,
        Number(rows[0].monto),
      ]);
      await comoPostgres(c);

      const despues = actual(await ventas(c, jefa.userId));
      expect((despues?.pedidos ?? 0) - (antes?.pedidos ?? 0)).toBe(1);
      expect((despues?.piezas ?? 0) - (antes?.piezas ?? 0)).toBe(2);
      expect(Number(despues?.monto ?? 0) - Number(antes?.monto ?? 0)).toBeCloseTo(750, 2);
    });
  }, 60_000);

  it("la auxiliar no ve las ventas", async () => {
    await expect(enTransaccion((c) => ventas(c, aux.userId))).rejects.toThrow(/ROL_INSUFICIENTE/);
  });
});

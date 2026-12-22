/**
 * Fase 6 · ventas_por_mes() contra la Supabase LOCAL: un pedido aprobado suma
 * al mes en curso como «existencia»; solo la administradora la ve. La siembra
 * vive en una transacción REPEATABLE READ que se deshace. Se SALTA sin Supabase.
 * B7-bis T1 (5; FX-07/3): con un pedido con cupón, uno con un renglón cancelado,
 * uno con preventa y uno con devolución, suma lo mismo que «Productos» de
 * Reportes, al centavo, y «Total vendido» = productos + envío − reclamaciones con
 * esas filas; los pedidos que nunca se vendieron (F, G y H) solo cuentan en
 * «Devuelto» (revisión de T1).
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { crearPedidoSql } from "../helpers/pedido-y-pago";
import { crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
import { ESPERADO_FX07, PEDIDOS_FX07, POR_MES_FX07 } from "../helpers/reportes-fx07";

// agregarVentas es pura; el cliente de servidor de su módulo no se usa aquí.
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => null }));
import {
  agregarVentas,
  type CompensacionVentaRow,
  type PedidoVentaRow,
  type RenglonVentaRow,
} from "@/lib/datos/reportes-admin";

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

  // B7-bis T1 (5; FX-07/3). La siembra va por SQL sin triggers (como tests/integracion/reportes-admin.test.ts),
  // con su paso a pagado en la bitácora, y se deshace. Antes ventas_por_mes sumaba precio × cantidad sin el
  // cupón y contaba el pedido no cancelado aunque no estuviera vendido: no cuadraba con «Productos».
  it("FX-07/3: cupón, renglón cancelado, preventa y devolución, al centavo y cuadrando con Reportes", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      const { rows: m } = await c.query<{ mes: string }>(
        "select to_char(now() at time zone 'America/Mexico_City', 'YYYY-MM') as mes",
      );
      const delMes = (f: Fila[], tipo: string) => f.find((x) => x.mes === m[0].mes && x.tipo === tipo);
      const antes = await ventas(c, jefa.userId);

      await c.query("set local session_replication_role = replica");
      const ids: Record<string, string> = {};
      for (const p of PEDIDOS_FX07) {
        const total = p.subtotal - p.descuento + p.envio_costo;
        const { rows } = await c.query<{ id: string }>(
          `insert into public.pedidos (numero, email, es_invitado, estado, subtotal, descuento, envio_costo, total,
                                       metodo_pago, paqueteria, direccion_envio)
           values ($1, $2, true, $3::public.estado_pedido, $4, $5, $6, $7, 'transferencia_manual', 'estafeta', '{}'::jsonb)
           returning id`,
          [`SK-${MARCA}-fx07-${p.clave}`, `${MARCA}-fx07${p.clave}@saskesita.test`, p.estado, p.subtotal, p.descuento,
           p.envio_costo, total.toFixed(2)],
        );
        ids[p.clave] = rows[0].id;
        // Los que nunca se vendieron (F, G y H) no pasaron por pagado: sin ese paso en la bitácora.
        if (!p.nuncaVendido)
          await c.query(
            `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues)
             values ('pedidos', $1, 'UPDATE', '{"estado": "pendiente_pago"}', '{"estado": "pagado"}')`,
            [rows[0].id],
          );
        for (const r of p.renglones)
          await c.query(
            `insert into public.pedido_items (pedido_id, producto_nombre, precio_unitario, cantidad, es_preventa,
                                              anticipo_monto, saldo_monto, cancelado_en, cancelacion_causa)
             values ($1, $2, $3::numeric, $4::int, $5::boolean, case when $5::boolean then $3::numeric * $4::int else 0 end,
                     0, case when $6::text is not null then now() end, $6::text)`,
            [rows[0].id, `${MARCA} FX-07 ${p.clave}`, r.precio, r.cantidad, r.es_preventa ?? false, r.cancelado ?? null],
          );
        for (const k of p.compensaciones)
          await c.query(
            `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, monto_de_saldo, estado,
                                                bonificacion_supuesto)
             values ($1, $2::text, array['reembolso', 'credito'], $3, $4, $5,
                     case when $2::text = 'bonificacion' then 'defecto' end)`,
            [rows[0].id, k.causa, k.monto_de_pago, k.monto_de_saldo ?? 0, k.estado],
          );
      }
      await c.query("set local session_replication_role = origin");

      const despues = await ventas(c, jefa.userId);
      const delta = (tipo: "existencia" | "preventa") => {
        const a = delMes(antes, tipo);
        const d = delMes(despues, tipo);
        return {
          pedidos: (d?.pedidos ?? 0) - (a?.pedidos ?? 0),
          piezas: (d?.piezas ?? 0) - (a?.piezas ?? 0),
          monto: Math.round(Number(d?.monto ?? 0) * 100 - Number(a?.monto ?? 0) * 100) / 100,
        };
      };
      expect({ existencia: delta("existencia"), preventa: delta("preventa") }).toEqual(POR_MES_FX07);

      // Las mismas filas que leen las consultas de Reportes, de estos pedidos: cuadran al centavo.
      const lista = Object.values(ids);
      const { rows: pedidos } = await c.query<PedidoVentaRow>(
        "select id, estado, subtotal, descuento, envio_costo from public.pedidos where id = any($1::uuid[])",
        [lista],
      );
      const { rows: renglones } = await c.query<RenglonVentaRow>(
        `select pedido_id, es_preventa, precio_unitario, cantidad, cancelado_en
           from public.pedido_items where pedido_id = any($1::uuid[])`,
        [lista],
      );
      const { rows: comps } = await c.query<CompensacionVentaRow>(
        `select pedido_id, causa, estado, monto_de_pago, monto_de_saldo
           from public.compensaciones where pedido_id = any($1::uuid[])`,
        [lista],
      );
      const v = agregarVentas(pedidos, renglones, comps);
      expect(v).toEqual(ESPERADO_FX07);
      expect(Math.round(v.productos * 100)).toBe(
        Math.round((POR_MES_FX07.existencia.monto + POR_MES_FX07.preventa.monto) * 100),
      );
    });
  }, 60_000);

  it("la auxiliar no ve las ventas", async () => {
    await expect(enTransaccion((c) => ventas(c, aux.userId))).rejects.toThrow(/ROL_INSUFICIENTE/);
  });
});

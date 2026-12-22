/**
 * 3d · Carreras (spec §6 «Idempotencia y carreras», §12 «Plazo»; I4, I6).
 *   - vencer contra subir el comprobante del saldo, 20 veces: nunca queda un
 *     pedido cancelado (ni un saldo cerrado) con una ronda abierta;
 *   - llegada contra cancelación del proveedor: gana una y el inventario cuadra.
 * B7: la carrera es contra `_vencer_preventa` de ESE pedido (vencerUno), que revalida la ronda
 * con todo bloqueado; el proceso global (vencer_anticipos_preventa) cancelaba también lo que
 * otras suites tenían a medio probar en paralelo (preventa-revertir-pena).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { sql } from "../helpers/pedido-y-pago";
import { datos, pagoSaldo, preventaVerificada, vencerSaldo, vencerUno } from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const REPETICIONES = 20;

describe.skipIf(!HAY_DB)("3d · carreras de preventa", () => {
  let jefa: UsuarioPrueba;
  let jefa2: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    jefa2 = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it(`vencer contra subir el comprobante del saldo (${REPETICIONES} veces) nunca cancela con ronda abierta`, async () => {
    for (let i = 0; i < REPETICIONES; i++) {
      const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
      datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
      const pago = (await pagoSaldo(p.id))!.id as string;
      await vencerSaldo(pago, 4);

      await Promise.allSettled([vencerUno(p.id, pago), conComprobante(pago)]);

      const [r] = await sql<{ estado: string; cerrado: boolean; ronda: number }>(
        `select pe.estado::text as estado, g.cerrado_en is not null as cerrado,
                (select count(*)::int from public.comprobantes c
                  where c.pago_id = g.id and c.estado_revision = 'en_revision') as ronda
           from public.pedidos pe join public.pagos g on g.id = $2
          where pe.id = $1`,
        [p.id, pago],
      );
      if (r.ronda > 0) {
        expect(r, `repetición ${i}: con ronda abierta no se vence`).toMatchObject({ estado: "por_validar", cerrado: false });
      } else {
        expect(r, `repetición ${i}: sin ronda, vencido`).toMatchObject({ estado: "cancelado", cerrado: true });
      }
    }
  }, 600_000);

  it("llegada contra cancelación del proveedor del mismo renglón: gana una y el inventario cuadra", async () => {
    for (let i = 0; i < 5; i++) {
      const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true, stock: 1 }]);

      await Promise.allSettled([
        jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: p.itemIds }),
        jefa2.sb.rpc("cancelar_preventa_renglones", {
          p_pedido_id: p.id,
          p_item_ids: p.itemIds,
          p_causa: "proveedor",
          p_motivo: "El proveedor canceló la preventa",
        }),
      ]);

      const [r] = await sql<{ apartadas: number; reservado: number; llego: boolean; cancelado: boolean }>(
        `select i.piezas_apartadas as apartadas, inv.stock_reservado as reservado,
                i.llegada_registrada_en is not null as llego, i.cancelado_en is not null as cancelado
           from public.pedido_items i join public.inventario inv on inv.variante_id = i.variante_id
          where i.id = $1`,
        [p.itemIds[0]],
      );
      expect(r.llego !== r.cancelado, `repetición ${i}: gana exactamente una`).toBe(true);
      expect(r.reservado, `repetición ${i}: I4`).toBe(r.apartadas);
    }
  }, 300_000);
});

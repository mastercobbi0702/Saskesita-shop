/**
 * B5 T12 · pendientes de B3 y B4 sobre preventas (0049 §T12), en la BD:
 *   3. _vencer_preventa (lo corre vencer_anticipos_preventa) contra
 *      chk_inventario_reservado_lte_actual: con el inventario ajustado y repuesto por las
 *      pantallas de la dueña vence limpio; una preventa pagada completa SIN su pieza apartada
 *      (legado: el relleno de la 0036 solo apartó las que tenían saldo) rompía el inventario y
 *      el vencimiento entero se deshacía en cada corrida, sin soltar lo apartado del otro
 *      renglón. Ahora vende solo lo que el inventario tiene y deja una incidencia.
 *   5. a_devolver del recordatorio y de la gracia de liquidar suma lo que llegó del saldo en
 *      rondas de «monto incompleto» (_recibido_de_pago, como _bolsa).
 * Los puntos 4 y 6 viven en devolucion-mixto-atrasado.test.ts y el 7 en tareas-hoy.test.ts.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { pedidoDe, rondaDe, sql } from "../helpers/pedido-y-pago";
import {
  confirmado,
  datos,
  pagoSaldo,
  preventaVerificada,
  renglonesDe,
  vencerSaldo,
  vencerUno,
  type PedidoPreventa,
  type RenglonPrueba,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)(
  "B5 T12 · pendientes de B3 y B4 sobre preventas (0049)",
  () => {
    let jefa: UsuarioPrueba;
    let aux: UsuarioPrueba;

    beforeAll(async () => {
      await asegurarConfig();
      jefa = await crearAdmin();
      aux = await crearAdmin("auxiliar");
    }, 120_000);
    afterAll(async () => {
      await limpiarTodo();
    }, 120_000);

    /** Pedido con todo llegado y su saldo creado (todavía sin aviso: no lo ve ninguna cola). */
    async function lista(
      renglones: RenglonPrueba[],
    ): Promise<{ p: PedidoPreventa; pago: string }> {
      const p = await preventaVerificada(jefa, renglones);
      datos(
        await jefa.sb.rpc("registrar_llegada", {
          p_pedido_id: p.id,
          p_item_ids: null,
        }),
      );
      return { p, pago: (await pagoSaldo(p.id))!.id as string };
    }

    /** Vence el saldo (hace 4 días: ya pasó la gracia) y corre _vencer_preventa, en una transacción. */
    const vencer = (x: { p: PedidoPreventa; pago: string }) =>
      confirmado(async (c) => {
        await vencerSaldo(x.pago, 4, c);
        return vencerUno(x.p.id, x.pago, c);
      });

    const ventas = async (varianteId: string, pedidoId: string) =>
      sql<{ delta: number }>(
        "select delta from public.movimientos_inventario where variante_id = $1 and pedido_id = $2 and motivo = 'venta_web'",
        [varianteId, pedidoId],
      );

    /** Una preventa pagada completa (R1) y otra con saldo (R2), cada una con su variante. */
    const MIXTA: RenglonPrueba[] = [
      { precio: 600, preventa: true, anticipoPct: 100, stock: 1 },
      { precio: 1000, preventa: true, stock: 1 },
    ];

    describe("3 · el vencimiento contra chk_inventario_reservado_lte_actual", () => {
      it("con el inventario ajustado al mínimo y repuesto desde el panel, vence limpio y vende la pagada", async () => {
        const x = await lista(MIXTA.map((r) => ({ ...r, stock: 3 })));
        const [v1, v2] = x.p.varianteIds;
        expect(await inventarioDe(v1)).toEqual({
          stock_actual: 3,
          stock_reservado: 1,
        });
        // La dueña no puede bajar de lo apartado: el mínimo es lo apartado.
        expect(
          (
            await jefa.sb.rpc("ajustar_inventario", {
              p_variante_id: v1,
              p_delta: -3,
              p_motivo: "merma",
              p_nota: "prueba T12",
            })
          ).error?.message,
        ).toBe("STOCK_APARTADO");
        datos(
          await jefa.sb.rpc("ajustar_inventario", {
            p_variante_id: v1,
            p_delta: -2,
            p_motivo: "merma",
            p_nota: "prueba T12",
          }),
        );
        datos(
          await jefa.sb.rpc("ajustar_inventario", {
            p_variante_id: v1,
            p_delta: 2,
            p_motivo: "reabasto",
            p_nota: "prueba T12",
          }),
        );

        expect(await vencer(x)).toBe("vencido");

        expect(
          (await pedidoDe(x.p.id)).estado,
          "la pagada completa sigue y se envía",
        ).toBe("pagado");
        expect(await inventarioDe(v1), "se vende la pieza apartada").toEqual({
          stock_actual: 2,
          stock_reservado: 0,
        });
        expect(
          await inventarioDe(v2),
          "la del saldo vencido vuelve a la venta",
        ).toEqual({ stock_actual: 3, stock_reservado: 0 });
        expect((await ventas(v1, x.p.id)).map((m) => Number(m.delta))).toEqual([
          -1,
        ]);
      }, 120_000);

      it("una pagada completa sin su pieza apartada (legado) ya no rompe el inventario: vence, suelta lo apartado y deja incidencia", async () => {
        const x = await lista(MIXTA);
        const [v1, v2] = x.p.varianteIds;
        // Legado (0036, relleno de preventas listas: solo apartó las que tenían saldo): R1 sin apartado.
        // La única pieza de esa variante sigue apartada, como si la tuviera otra clienta.
        await sql(
          "update public.pedido_items set piezas_apartadas = 0 where id = $1",
          [x.p.itemIds[0]],
        );
        expect(await inventarioDe(v1)).toEqual({
          stock_actual: 1,
          stock_reservado: 1,
        });

        // Antes de la 0049 esto fallaba con chk_inventario_reservado_lte_actual y se deshacía todo.
        expect(await vencer(x)).toBe("vencido");

        const [r1, r2] = await renglonesDe(x.p);
        expect(r1).toMatchObject({ cancelado_en: null, piezas_apartadas: 0 });
        expect(r2).toMatchObject({
          cancelacion_causa: "no_liquidado",
          piezas_apartadas: 0,
        });
        expect(
          await inventarioDe(v2),
          "lo apartado del renglón vencido se suelta",
        ).toEqual({
          stock_actual: 1,
          stock_reservado: 0,
        });
        expect(
          await inventarioDe(v1),
          "no se vende una pieza que el inventario no tiene",
        ).toEqual({
          stock_actual: 1,
          stock_reservado: 1,
        });
        expect(await ventas(v1, x.p.id)).toEqual([]);
        const inc = await sql<{ error: string }>(
          "select error from public.procesos_incidencias where pedido_id = $1 and proceso = 'vencer_anticipos_preventa'",
          [x.p.id],
        );
        expect(inc.map((i) => i.error)).toEqual([
          `PREVENTA_PAGADA_SIN_PIEZA:${v1}:1`,
        ]);
        expect((await pedidoDe(x.p.id)).estado).toBe("pagado");
      }, 120_000);
    });

    describe("5 · a_devolver del recordatorio y de la gracia de liquidar", () => {
      it("suma lo que ya llegó del saldo en una ronda de «monto incompleto», en el dato y en el correo", async () => {
        // $1,000 al 50 %: adelantó $500 y el saldo es de $500; de él llegaron $300 (faltan $200).
        const x = await lista([{ precio: 1000, preventa: true }]);
        await conComprobante(x.pago);
        const r = await aux.sb.rpc("rechazar_revision", {
          p_pago_id: x.pago,
          p_comprobante_ids: await rondaDe(x.pago),
          p_motivo: "Llegó solo una parte del monto",
          p_tipo: "monto_incompleto",
          p_faltante: 200,
        });
        expect(r.error, r.error?.message).toBeNull();
        const envio = Number(
          (
            await sql<{ e: string }>(
              "select envio_costo as e from public.pedidos where id = $1",
              [x.p.id],
            )
          )[0].e,
        );
        const esperado = 500 + 300 + envio;

        for (const tipo of [
          "recordatorio_liquidar",
          "gracia_liquidar",
        ] as const) {
          const [{ render }] = await sql<{ render: Render }>(
            `select public._render_aviso_pedido(jsonb_populate_record(null::public.avisos, jsonb_build_object(
                    'pedido_id', $1::uuid, 'tipo', $2::text, 'para', 'clienta',
                    'datos', jsonb_build_object('pago_id', $3::uuid)))) as render`,
            [x.p.id, tipo, x.pago],
          );
          expect(Number(render.preventa?.a_devolver), tipo).toBe(esperado);
          const correo = PLANTILLAS[tipo](
            render,
            "https://saskesitashop.com.mx",
          ).parrafos.join(" ");
          expect(correo, tipo).toContain(`lo que pagaste (${pesos(esperado)})`);
        }
      }, 120_000);
    });
  },
);

/**
 * 3k · El snippet de invariantes (runbook Pasos 7 y 8; carga) detecta cada violación.
 * Cada caso rompe UNA invariante en un pedido propio, dentro de una transacción que se
 * deshace y con los triggers apagados (session_replication_role = replica), y revisa
 * que el snippet la reporte con la clave correcta.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { violacionesInvariantes } from "../helpers/invariantes";
import { conComprobante, crearPedidoPrueba, enTransaccion, type PedidoPrueba } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

describe.skipIf(!credencialesPresentes())("Invariantes I1–I9 (supabase/snippets/invariantes_pedido_confiable.sql)", () => {
  const inicio = new Date(Date.now() - 60_000);
  const p: Record<string, PedidoPrueba> = {};

  beforeAll(async () => {
    for (const k of ["sano", "i1a", "i1b", "i2", "i3", "i4", "i5", "i6", "i7", "i9", "i9b"]) p[k] = await crearPedidoPrueba();
    p.i8 = await crearPedidoPrueba({ preventa: true, precio: 900 });
    p.extra = await crearPedidoPrueba({ preventa: true, precio: 900 });
    await conComprobante(p.i1b.pagoId); // queda en por_validar (T4)
    await conComprobante(p.i6.pagoId);
  }, 120_000);

  afterAll(() => limpiarTodo(), 120_000);

  it("un pedido sano no aparece", async () => {
    const v = await violacionesInvariantes(inicio);
    expect(v.filter((x) => x.clave === p.sano.numero)).toEqual([]);
  });

  it("I1 · un comprobante en revisión sobre un cargo envio_extra no es violación (0036 deja el pedido en preventa_anticipo)", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("set local session_replication_role = replica");
      await c.query("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.extra.id]);
      await c.query("set local session_replication_role = origin"); // el trigger real decide el estado
      const pago = (
        await c.query(
          `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
           values ($1, 'transferencia_manual', 150, 'pendiente', 'envio_extra') returning id`,
          [p.extra.id],
        )
      ).rows[0].id;
      await c.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, $2)", [
        pago,
        `envio_extra/${pago}.png`,
      ]);
      const { rows } = await c.query("select estado from public.pedidos where id = $1", [p.extra.id]);
      expect(rows[0].estado).toBe("preventa_anticipo");
      const v = await violacionesInvariantes(inicio, c);
      expect(v.filter((x) => x.clave === p.extra.numero)).toEqual([]);
    });
  });

  // Revisión 2 de B7-ter T1 (D-d): el panel adjunta el saldo de una preventa que cayó por no liquidarse en un
  // mixto que siguió vivo; el pedido se queda en su estado (pagado, enviado…) mientras la ronda espera
  // revisión. No es violación. Con la preventa viva y su saldo por pagar, la misma ronda sí lo es.
  it("I1 · la ronda del saldo de una preventa caída en un pedido vivo no es violación; con la preventa viva, sí", async () => {
    for (const [caida, esperado] of [[true, []], [false, ["I1"]]] as const) {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("set local session_replication_role = replica");
        // pagado (lo de existencia por preparar): con la preventa viva sin llegar, enviado sería además I8.
        await c.query("update public.pedidos set estado = 'pagado' where id = $1", [p.extra.id]);
        if (caida) {
          await c.query(
            `update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0
              where pedido_id = $1 and es_preventa`,
            [p.extra.id],
          );
        }
        const pago = (
          await c.query(
            `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
             values ($1, 'transferencia_manual', 450, 'pendiente', 'saldo') returning id`,
            [p.extra.id],
          )
        ).rows[0].id;
        await c.query(
          "insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, ronda) values ($1, $2, 'panel', 'en_revision', 1)",
          [pago, `${MARCA}/i1caida/${pago}.png`],
        );
        const v = await violacionesInvariantes(inicio, c);
        expect(v.filter((x) => x.clave === p.extra.numero).map((x) => x.invariante), caida ? "caída" : "viva").toEqual(
          esperado,
        );
      });
    }
  });

  it("I3 · el comprobante que el panel adjunta tras 8 de la clienta no es violación (0047 §2: el panel no tiene el tope de 8)", async () => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("set local session_replication_role = replica");
      // 8 de la clienta en 3 rondas de «monto incompleto» y el 9.º, del panel, en revisión.
      await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, ronda,
                                          tipo_rechazo, motivo_rechazo)
         select $1, $2 || g, 'cuenta', 'rechazado', (g + 2) / 3, 'monto_incompleto', 'Falta una parte del monto.'
           from generate_series(1, 8) g`,
        [p.i3.pagoId, `${MARCA}/i3panel/${p.i3.pagoId}-`],
      );
      await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, ronda)
         values ($1, $2, 'panel', 'en_revision', 4)`,
        [p.i3.pagoId, `${MARCA}/i3panel/${p.i3.pagoId}-panel`],
      );
      // Lo que haría el trigger con el comprobante en revisión (I1).
      await c.query("update public.pedidos set estado = 'por_validar' where id = $1", [p.i3.id]);
      const v = await violacionesInvariantes(inicio, c);
      expect(v.filter((x) => x.clave === p.i3.numero)).toEqual([]);
    });
  });

  it("I9 · el saldo que se liquida con lo recibido de su ronda de «monto incompleto» no es violación (0048 §10.4); si no lo cubre, sí", async () => {
    for (const [cubre, esperado] of [[true, []], [false, ["I9"]]] as const) {
      await enTransaccion(async (c) => {
        await c.query("set local lock_timeout = '5s'");
        await c.query("set local session_replication_role = replica");
        const { rows } = await c.query("select monto::float8 as monto from public.pagos where id = $1", [p.i9b.pagoId]);
        const monto = Number(rows[0].monto);
        // Lo que haría _cancelar_renglones_preventa: su única ronda rechazada por «monto incompleto»
        // ya cubre el monto (que bajó al revocar) y el pago queda aprobado sin una ronda aceptada.
        await c.query(
          `insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, ronda,
                                            tipo_rechazo, motivo_rechazo, faltante, recibido)
           values ($1, $2, 'cuenta', 'rechazado', 1, 'monto_incompleto', 'Falta una parte del monto.', 100, $3)`,
          [p.i9b.pagoId, `${MARCA}/i9b/${p.i9b.pagoId}.png`, cubre ? monto + 50 : monto - 1],
        );
        await c.query("update public.pagos set estado = 'aprobado' where id = $1", [p.i9b.pagoId]);
        const v = await violacionesInvariantes(inicio, c);
        expect(v.filter((x) => x.clave === p.i9b.numero).map((x) => x.invariante)).toEqual(esperado);
      });
    }
  });

  const CASOS: [string, string, (c: Client) => Promise<string>][] = [
    ["I1", "por_validar sin comprobante", async (c) => {
      await c.query("update public.pedidos set estado = 'por_validar' where id = $1", [p.i1a.id]);
      return p.i1a.numero;
    }],
    ["I1", "pendiente_pago con comprobante en revisión", async (c) => {
      await c.query("update public.pedidos set estado = 'pendiente_pago' where id = $1", [p.i1b.id]);
      return p.i1b.numero;
    }],
    ["I2", "dos pagos iniciales pendientes", async (c) => {
      await c.query("drop index if exists public.uq_pagos_inicial_pendiente");
      await c.query(
        `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
         values ($1, 'transferencia_manual', 300, 'pendiente', 'completo')`,
        [p.i2.id],
      );
      return p.i2.numero;
    }],
    ["I3", "cuatro comprobantes en revisión", async (c) => {
      await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, ronda)
         select $1, $2 || g, 'panel', 'en_revision', 1 from generate_series(1, 4) g`,
        [p.i3.pagoId, `${MARCA}/i3/${p.i3.pagoId}-`],
      );
      return p.i3.numero;
    }],
    ["I3", "nueve comprobantes de la clienta", async (c) => {
      await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, estado_revision, ronda,
                                          tipo_rechazo, motivo_rechazo)
         select $1, $2 || g, 'cuenta', 'rechazado', (g + 2) / 3, 'monto_incompleto', 'Falta una parte del monto.'
           from generate_series(1, 9) g`,
        [p.i3.pagoId, `${MARCA}/i3cuenta/${p.i3.pagoId}-`],
      );
      return p.i3.numero;
    }],
    ["I4", "reserva descuadrada", async (c) => {
      await c.query("update public.inventario set stock_reservado = stock_reservado + 1 where variante_id = $1", [
        p.i4.varianteId,
      ]);
      return p.i4.varianteId;
    }],
    ["I5", "credito_devuelto en un pedido abierto", async (c) => {
      await c.query("update public.pedidos set credito_devuelto = true where id = $1", [p.i5.id]);
      return p.i5.numero;
    }],
    ["I6", "cancelado por plazo con comprobante en revisión", async (c) => {
      await c.query(
        "update public.pedidos set estado = 'cancelado', cancelado_origen = 'plazo', cancelado_en = now() where id = $1",
        [p.i6.id],
      );
      return p.i6.numero;
    }],
    ["I7", "compensación mayor que lo pagado", async (c) => {
      await c.query(
        "insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago) values ($1, 'revocacion', '{reembolso}', 99999)",
        [p.i7.id],
      );
      return p.i7.numero;
    }],
    ["I8", "en logística con la preventa sin llegar", async (c) => {
      await c.query("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.i8.id]);
      return p.i8.numero;
    }],
    ["I9", "transferencia aprobada sin comprobante aceptado", async (c) => {
      await c.query("update public.pagos set estado = 'aprobado' where id = $1", [p.i9.pagoId]);
      return p.i9.numero;
    }],
  ];

  // I2 solo se rompe con `drop index` en pagos (candado fuerte): va sola, con PRUEBA_ENCENDIDO=1.
  const FUERTES = process.env.PRUEBA_ENCENDIDO === "1";
  it.each(CASOS.filter(([inv]) => inv !== "I2" || FUERTES))("%s · %s", async (invariante, _nombre, romper) => {
    await enTransaccion(async (c) => {
      await c.query("set local lock_timeout = '5s'");
      await c.query("set local session_replication_role = replica");
      const clave = await romper(c);
      const v = await violacionesInvariantes(inicio, c);
      expect(v.filter((x) => x.clave === clave).map((x) => x.invariante)).toContain(invariante);
    });
  });
});

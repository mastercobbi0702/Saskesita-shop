/**
 * 3e · _cancelar_pedido_interno: libera stock y saldo sin es_admin() (A.2),
 * para que «Cancelar mi compra» funcione desde el servidor.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";
import { darSaldo, pagar, pedidoDe, pedir, sql } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();

const cancelar = (id: string) =>
  sql("select public._cancelar_pedido_interno($1, 'clienta', 'La clienta canceló su compra')", [id]);

describe.skipIf(!HAY_DB)("_cancelar_pedido_interno (0036 §E2)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("sin pago: libera la reserva y deja origen y motivo", async () => {
    const p = await pedir([{ precio: 300, cantidad: 2 }]);
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 2 });

    await cancelar(p.id);

    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("cancelado");
    expect(ped.cancelado_origen).toBe("clienta");
    expect(ped.motivo_cancelacion).toBe("La clienta canceló su compra");
    expect(ped.cancelado_en).not.toBeNull();
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 0 });
  });

  it("pagado: repone lo vendido una sola vez (idempotente)", async () => {
    const p = await pedir([{ precio: 300, cantidad: 2 }]);
    await pagar(jefa, p.pagoId);
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 8, stock_reservado: 0 });

    await cancelar(p.id);
    await cancelar(p.id);

    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 0 });
    const mov = await sql<{ n: number }>(
      "select count(*)::int as n from public.movimientos_inventario where pedido_id = $1 and nota = 'reposicion_cancelacion'",
      [p.id],
    );
    expect(mov[0].n).toBe(1);
  });

  it("devuelve el saldo a favor aplicado con la lógica de reponer_credito_pedido", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 100);
    const p = await pedir([{ precio: 500 }], { clienta: u, usarSaldo: true });

    await cancelar(p.id);

    const s = await sql<{ total: string }>(
      "select coalesce(sum(monto), 0) as total from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
      [p.id],
    );
    expect(Number(s[0].total)).toBe(100);
    expect((await pedidoDe(p.id)).credito_devuelto).toBe(true);
  });

  it("con saldo ya comprometido en una compensación viva (Ks > 0) solo emite S − Ks", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 200);
    const p = await pedir([{ precio: 1000 }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    await sql(
      "select public._crear_compensacion($1, 'cancelacion_con_pago', array['reembolso','credito'], 0, 50)",
      [p.id],
    );

    await cancelar(p.id);

    const s = await sql<{ total: string }>(
      "select coalesce(sum(monto), 0) as total from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
      [p.id],
    );
    expect(Number(s[0].total)).toBe(150);
    expect((await pedidoDe(p.id)).credito_devuelto).toBe(true);
  });

  it("contra entrega de legado en preparación sin pago: también libera la reserva", async () => {
    const p = await pedir([{ precio: 300 }], { metodo: "contra_entrega" });
    await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]);
    expect((await inventarioDe(p.varianteIds[0])).stock_reservado).toBe(1);

    await cancelar(p.id);

    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 10, stock_reservado: 0 });
  });

  it("anon y authenticated no la pueden ejecutar", async () => {
    const u = await crearUsuario();
    for (const cliente of [anonimo(), u.sb]) {
      const r = await cliente.rpc("_cancelar_pedido_interno", {
        p_pedido_id: "00000000-0000-0000-0000-000000000000",
        p_origen: "clienta",
        p_motivo: "x",
      });
      expect(r.data).toBeNull();
      expect(r.error?.message ?? "").toMatch(/permission denied|Could not find/);
    }
  });
});

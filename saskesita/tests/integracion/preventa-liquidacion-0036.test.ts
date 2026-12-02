/**
 * 3d · D1: liquidación del saldo de una preventa (spec §3.3.5, §3.3.6, §9.3).
 *   - con la pieza apartada, aprobar descuenta stock_actual Y stock_reservado;
 *   - sin apartado exige DISPONIBLE (antes bastaba stock_actual);
 *   - un renglón cancelado no se cobra ni toca el inventario;
 *   - el núcleo sin rol (_aprobar_saldo_preventa) liquida un saldo de $0;
 *   - crear_pago_saldo_preventa devuelve el pago existente y ya no pasa a por_validar.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { pagoDe, pedidoDe, sql, type Fila } from "../helpers/pedido-y-pago";
import {
  apartarPorSql,
  datos,
  permisos,
  preventaVerificada,
  renglonesDe,
} from "../helpers/preventas";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3d · liquidación del saldo (0036 §D1)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("con la pieza apartada descuenta stock_actual y stock_reservado y vende el renglón", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true, stock: 3 }]);
    const pago = await apartarPorSql(p);
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 3, stock_reservado: 1 });
    await conComprobante(pago);

    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: pago, aprobar: true }));

    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 2, stock_reservado: 0 });
    const [r] = await renglonesDe(p);
    expect(r).toMatchObject({ piezas_apartadas: 0, saldo: 0 });
  });

  it("sin apartado exige DISPONIBLE: la pieza reservada por otra compra no se vende dos veces", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true, stock: 1 }]);
    const pago = await apartarPorSql(p);
    // El renglón pierde su apartado; la única pieza sigue reservada (por «otra» compra).
    await sql("update public.pedido_items set piezas_apartadas = 0 where pedido_id = $1", [p.id]);
    await conComprobante(pago);

    const r = await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: pago, aprobar: true });

    expect(r.error?.message ?? "").toContain("SIN_STOCK");
    expect((await pagoDe(pago)).estado, "no se aprueba a medias").toBe("pendiente");
  });

  it("un renglón cancelado no se cobra ni toca el inventario", async () => {
    const p = await preventaVerificada(jefa, [
      { precio: 1000, preventa: true, stock: 2 },
      { precio: 600, preventa: true, stock: 2 },
    ]);
    await sql(
      `update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'proveedor', saldo_monto = 0
        where id = $1`,
      [p.itemIds[1]],
    );
    const pago = await apartarPorSql(p);
    expect(Number((await pagoDe(pago)).monto)).toBe(500);
    await conComprobante(pago);

    datos(await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: pago, aprobar: true }));

    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 1, stock_reservado: 0 });
    expect(await inventarioDe(p.varianteIds[1]), "el cancelado no se vende").toEqual({
      stock_actual: 2,
      stock_reservado: 0,
    });
  });

  it("el núcleo sin rol exige comprobante con monto y liquida solo un saldo de $0", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true, stock: 2 }]);
    const pago = await apartarPorSql(p);
    await expect(sql("select public._aprobar_saldo_preventa($1)", [pago]), "trg_pagos_guarda").rejects.toThrow();

    await sql("update public.pagos set monto = 0 where id = $1", [pago]);
    const [r] = await sql<{ r: Fila }>("select public._aprobar_saldo_preventa($1) as r", [pago]);

    expect(r.r).toMatchObject({ ok: true });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await inventarioDe(p.varianteIds[0])).toEqual({ stock_actual: 1, stock_reservado: 0 });
  });

  it("validar_pago_saldo(false) ya no rechaza una transferencia: eso es de rechazar_revision", async () => {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
    const pago = await apartarPorSql(p);
    await conComprobante(pago);

    const r = await rpcComoPersonal(jefa, "validar_pago_saldo", { p_pago_id: pago, aprobar: false });

    expect(r.error?.message ?? "").toContain("RECHAZO_SOLO_POR_COMPROBANTE");
  });

  it("crear_pago_saldo_preventa devuelve el pago que ya existe y no cambia el estado", async () => {
    const clienta = await crearUsuario();
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }], { clienta });
    const pago = await apartarPorSql(p);

    const r = datos<{ pago_id: string; monto: number }>(
      await clienta.sb.rpc("crear_pago_saldo_preventa", { p_pedido_id: p.id }),
    );

    expect(r.pago_id).toBe(pago);
    expect(Number(r.monto)).toBe(500);
    expect((await pedidoDe(p.id)).estado, "ya no pasa a por_validar (0034:847)").toBe("preventa_anticipo");
  });

  it("si tiene que crearlo, el pago de saldo vence al fin del día dentro de 7 días", async () => {
    const clienta = await crearUsuario();
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }], { clienta });
    await sql("update public.pedidos set preventa_lista_en = now() where id = $1", [p.id]);

    const r = datos<{ pago_id: string; vence_en: string }>(
      await clienta.sb.rpc("crear_pago_saldo_preventa", { p_pedido_id: p.id }),
    );

    const [esperado] = await sql<{ ok: boolean }>(
      "select vence_en = public._fin_de_dia(now() + interval '7 days') as ok from public.pagos where id = $1",
      [r.pago_id],
    );
    expect(esperado.ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });

  it("permisos: crear_pago_saldo_preventa para authenticated; validar_pago_saldo ya no (0037); el núcleo para nadie", async () => {
    expect(await permisos("public.validar_pago_saldo(uuid, boolean)")).toEqual({
      anon: false,
      authenticated: false,
      service_role: true,
    });
    expect(await permisos("public.crear_pago_saldo_preventa(uuid)")).toMatchObject({
      anon: false,
      authenticated: true,
    });
    expect(await permisos("public._aprobar_saldo_preventa(uuid)")).toEqual({
      anon: false,
      authenticated: false,
      service_role: false,
    });
  });
});

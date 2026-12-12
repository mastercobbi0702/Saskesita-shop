/**
 * 3b · Cobrar y entregar contra entrega desde el panel (spec pedido confiable
 * §3.6 «Contra entrega»; §1.1 T7, T7b, T17 y T19; §10 casos 23 y 25).
 *
 *   registrar_pago_contra_entrega — «Pagado» (envoltorio de 0033);
 *   entregar_contra_entrega       — «Entregado y pagado»: cobra si falta, vende
 *                                   la reserva del legado y admite el tardío
 *                                   ≤ 7 días si hay disponible. Un solo aviso.
 *
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { comoUsuario, rpcComoPersonal } from "../helpers/pedido-confiable";
import { avisosDePedido, envejecerPedido, pagoDe, pedidoDe, pedir, sql } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("3b · contra entrega desde el panel (0036)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Contra entrega de 1 pieza (precio 300) sobre una variante con `stock`. */
  async function contraEntrega(stock = 5, opts: Parameters<typeof pedir>[1] = {}) {
    const v = await crearVariante({ precio: 300, stock });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      metodo: "contra_entrega",
      cp: "39300",
      ...opts,
    });
    return { ...p, varianteId: v.varianteId };
  }

  const pagado = (quien: UsuarioPrueba, id: string) =>
    quien.sb.rpc("registrar_pago_contra_entrega", { p_pedido_id: id });
  const entregar = (quien: UsuarioPrueba, id: string) =>
    quien.sb.rpc("entregar_contra_entrega", { p_pedido_id: id });

  it("«Pagado»: cobra, vende la reserva y es idempotente", async () => {
    const p = await contraEntrega();
    const r = await pagado(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect((await pagado(aux, p.id)).data).toMatchObject({ ok: true, ya_pagado: true });
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  }, 120_000);

  it("«Pagado» toma el pago antes que el pedido, como cancelar_pedido_panel (sin abrazo mortal)", async () => {
    const p = await contraEntrega();
    const [b, a] = [new Client({ connectionString: DB_URL }), new Client({ connectionString: DB_URL })];
    await b.connect();
    await a.connect();
    try {
      // B (p. ej. una cancelación en curso) tiene el pago pendiente.
      await b.query("begin");
      await b.query("select 1 from public.pagos where id = $1 for update", [p.pagoId]);

      await a.query("begin");
      await a.query("set local lock_timeout = '3s'");
      await comoUsuario(a, aux.userId);
      const { rows } = await a.query<{ pid: number }>("select pg_backend_pid() as pid");
      const cobro = a
        .query("select public.registrar_pago_contra_entrega($1)", [p.id])
        .then(() => "sin error", (e: Error) => e.message);

      // Espera a que A quede formada por un lock.
      for (let i = 0; i < 50; i++) {
        const [w] = await sql<{ t: string | null }>(
          "select wait_event_type as t from pg_stat_activity where pid = $1",
          [rows[0].pid],
        );
        if (w?.t === "Lock") break;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      // Una tercera conexión: A espera el pago SIN tener el pedido.
      await expect(
        sql("select 1 from public.pedidos where id = $1 for update nowait", [p.id]),
      ).resolves.toHaveLength(1);

      expect(await cobro).toMatch(/lock timeout/);
    } finally {
      await a.query("rollback").catch(() => undefined);
      await b.query("rollback").catch(() => undefined);
      await a.end();
      await b.end();
    }
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
  }, 120_000);

  it("legado en logística con el pago pendiente: «Pagado» no aplica; «Entregado y pagado» lo cierra (T19)", async () => {
    const p = await contraEntrega();
    await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]); // tipo #1005

    expect((await pagado(aux, p.id)).error?.message ?? "").toContain("ESTADO_NO_COBRABLE");

    const r = await entregar(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();
    const ped = await pedidoDe(p.id);
    expect(ped.estado).toBe("entregado");
    expect(ped.entregado_en).not.toBeNull();
    expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  }, 120_000);

  it("desde pendiente de pago cobra y entrega con un solo aviso (T7b)", async () => {
    const p = await contraEntrega();
    const r = await entregar(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedidoDe(p.id)).estado).toBe("entregado");
    expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
    const avisos = (await avisosDePedido(p.id)).filter((a) => a.tipo !== "pedido_recibido" && a.tipo !== "tienda_pedido_nuevo");
    expect(avisos.map((a) => [a.tipo, a.clave_idem])).toEqual([["entregado_contra_entrega", `ce:${p.id}`]]);
  }, 120_000);

  it("desde pagado solo entrega; repetir no hace nada", async () => {
    const p = await contraEntrega();
    await pagado(aux, p.id);
    expect((await entregar(aux, p.id)).error).toBeNull();
    expect((await entregar(aux, p.id)).data).toEqual({ ok: true, ya_entregado: true });
    expect(await inventarioDe(p.varianteId), "no vende dos veces").toEqual({ stock_actual: 4, stock_reservado: 0 });
  }, 120_000);

  it("tardío: un apartado vencido hace ≤ 7 días se entrega si hay disponible; si no, SIN_STOCK_TARDIO sin cambios (T17)", async () => {
    const conPieza = await contraEntrega(5);
    const sinPieza = await contraEntrega(1);
    await envejecerPedido(conPieza.id, 73);
    await envejecerPedido(sinPieza.id, 73);
    for (let i = 0; i < 15; i++) {
      const [a, b] = [await pedidoDe(conPieza.id), await pedidoDe(sinPieza.id)];
      if (a.estado === "cancelado" && b.estado === "cancelado") break;
      await DB.rpc("liberar_reservas_vencidas");
    }
    // Otra clienta aparta la única pieza de la segunda variante.
    await pedir([{ variante_id: sinPieza.varianteId, cantidad: 1 }]);

    const r = await entregar(aux, conPieza.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(await pedidoDe(conPieza.id)).toMatchObject({ estado: "entregado", cancelado_origen: null });
    expect(await inventarioDe(conPieza.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });

    expect((await entregar(aux, sinPieza.id)).error?.message ?? "").toContain("SIN_STOCK_TARDIO");
    expect((await pedidoDe(sinPieza.id)).estado).toBe("cancelado");
    expect((await pagoDe(sinPieza.pagoId)).estado).toBe("pendiente");
  }, 120_000);

  it("un cancelado por el panel no se entrega (NO_REACTIVABLE)", async () => {
    const p = await contraEntrega();
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: p.id, p_motivo: "No se presentó" });
    expect((await entregar(aux, p.id)).error?.message ?? "").toContain("NO_REACTIVABLE");
  }, 120_000);

  it("solo contra entrega y solo administradora o auxiliar", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const transferencia = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    expect((await entregar(aux, transferencia.id)).error?.message ?? "").toContain("METODO_NO_ES_EFECTIVO");

    const p = await contraEntrega();
    expect((await pagado(almacen, p.id)).error?.message ?? "").toContain("ROL_INSUFICIENTE");
    expect((await entregar(almacen, p.id)).error?.message ?? "").toContain("ROL_INSUFICIENTE");
  }, 120_000);

  it("al entregarse le da sus puntos a la clienta una sola vez", async () => {
    const clienta = await crearUsuario();
    const p = await contraEntrega(5, { sb: clienta.sb, email: clienta.email });
    expect((await entregar(aux, p.id)).error).toBeNull();
    const { data } = await DB.from("cuenta_puntos").select("puntos").eq("cliente_id", clienta.clienteId!).single();
    expect(Number(data?.puntos)).toBe(3);
  }, 120_000);
});

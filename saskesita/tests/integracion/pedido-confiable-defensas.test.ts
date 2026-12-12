/**
 * 3a · Defensas de 0036 en la BD (spec pedido confiable §1.7 y §2.1,
 * triggers 4, 5, 6, 8 y 9). La vía vieja del panel sigue funcionando con
 * comprobante; sin comprobante, o al rechazar, la BD lo impide.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  conComprobante,
  consultaPg,
  crearPedidoPrueba,
  enTransaccion,
  errorSql,
  reservasCuadran,
  rpcComoPersonal,
} from "../helpers/pedido-confiable";
import { asegurarConfig, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3a · defensas de pagos, pedidos y bitácora", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("validar_pago sin comprobante → PAGO_SIN_COMPROBANTE; con comprobante aprueba y acepta la ronda", async () => {
    const p = await crearPedidoPrueba();
    const sin = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(sin.error?.message ?? "").toContain("PAGO_SIN_COMPROBANTE");
    expect(await inventarioDe(p.varianteId), "nada cambió").toEqual({ stock_actual: 5, stock_reservado: 1 });

    const comp = await conComprobante(p.pagoId);
    const con = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(con.error, con.error?.message).toBeNull();
    const [c] = await consultaPg<{ estado_revision: string; revisado_por: string; revisado: boolean }>(
      "select estado_revision, revisado_por, revisado_en is not null as revisado from public.comprobantes where id = $1",
      [comp],
    );
    expect(c).toEqual({ estado_revision: "aceptado", revisado_por: jefa.userId, revisado: true });
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
  });

  it("rechazar una transferencia ya no es posible (RECHAZO_SOLO_POR_COMPROBANTE) y la reserva sigue", async () => {
    const p = await crearPedidoPrueba();
    await conComprobante(p.pagoId);
    const r = await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: false });
    expect(r.error?.message ?? "").toContain("RECHAZO_SOLO_POR_COMPROBANTE");
    const [g] = await consultaPg<{ estado: string }>("select estado from public.pagos where id = $1", [p.pagoId]);
    expect(g.estado).toBe("pendiente");
    expect(await inventarioDe(p.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 1 });
  });

  it("un pago de transferencia aprobado no regresa; los de otros métodos no pasan por la guarda", async () => {
    const p = await crearPedidoPrueba();
    await conComprobante(p.pagoId);
    expect((await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true })).error).toBeNull();
    const ce = await crearPedidoPrueba({ metodo: "contra_entrega" });
    await enTransaccion(async (c) => {
      expect(await errorSql(c, "update public.pagos set estado = 'pendiente' where id = $1", [p.pagoId])).toMatch(
        /PAGO_APROBADO_INMUTABLE/,
      );
      expect(await errorSql(c, "update public.pagos set estado = 'rechazado' where id = $1", [ce.pagoId])).toBeNull();
    });
    const efectivo = await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: ce.id });
    expect(efectivo.error, efectivo.error?.message).toBeNull();
  });

  it("al cancelar: origen 'panel' desde el panel, 'sistema' sin sesión, y el explícito se respeta", async () => {
    const porPanel = await crearPedidoPrueba();
    const c = await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: porPanel.id, p_motivo: "Prueba" });
    expect(c.error, c.error?.message).toBeNull();
    const porSistema = await crearPedidoPrueba();
    const explicito = await crearPedidoPrueba();
    await enTransaccion(async (tx) => {
      await tx.query("update public.pedidos set estado = 'cancelado' where id = $1", [porSistema.id]);
      await tx.query("update public.pedidos set estado = 'cancelado', cancelado_origen = 'plazo' where id = $1", [
        explicito.id,
      ]);
      const { rows } = await tx.query(
        `select id, cancelado_origen, cancelado_en is not null as con_fecha from public.pedidos
          where id = any ($1::uuid[])`,
        [[porPanel.id, porSistema.id, explicito.id]],
      );
      const por = Object.fromEntries(rows.map((r) => [r.id, r]));
      expect(por[porPanel.id]).toMatchObject({ cancelado_origen: "panel", con_fecha: true });
      expect(por[porSistema.id]).toMatchObject({ cancelado_origen: "sistema", con_fecha: true });
      expect(por[explicito.id]).toMatchObject({ cancelado_origen: "plazo", con_fecha: true });
    });
  });

  it("un pedido reactivado y vuelto a cancelar toma el origen nuevo, no el viejo", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (tx) => {
      await tx.query("update public.pedidos set estado = 'cancelado', cancelado_origen = 'plazo' where id = $1", [p.id]);
      await tx.query("update public.pedidos set estado = 'pagado' where id = $1", [p.id]);
      await tx.query("update public.pedidos set estado = 'cancelado' where id = $1", [p.id]);
      const { rows } = await tx.query("select cancelado_origen from public.pedidos where id = $1", [p.id]);
      expect(rows[0].cancelado_origen).toBe("sistema");
    });
  });

  it("al pasar a entregado se fija entregado_en (A.2: de ahí corren los 5 días hábiles)", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (tx) => {
      await tx.query("update public.pedidos set estado = 'enviado' where id = $1", [p.id]);
      await tx.query("update public.pedidos set estado = 'entregado' where id = $1", [p.id]);
      const { rows } = await tx.query("select entregado_en is not null as ok from public.pedidos where id = $1", [p.id]);
      expect(rows[0].ok).toBe(true);
    });
  });

  it("cancelar devuelve las piezas apartadas al inventario (trigger 9)", async () => {
    const p = await crearPedidoPrueba({ preventa: true, precio: 1000 });
    await enTransaccion(async (tx) => {
      await tx.query("update public.inventario set stock_actual = 3, stock_reservado = stock_reservado + 1 where variante_id = $1", [
        p.varianteId,
      ]);
      await tx.query("update public.pedido_items set piezas_apartadas = 1 where pedido_id = $1", [p.id]);
      await tx.query("update public.pedidos set estado = 'cancelado' where id = $1", [p.id]);
      const { rows } = await tx.query(
        `select (select stock_reservado from public.inventario where variante_id = $1) as reservado,
                (select piezas_apartadas from public.pedido_items where pedido_id = $2) as apartadas`,
        [p.varianteId, p.id],
      );
      expect(rows[0]).toEqual({ reservado: 0, apartadas: 0 });
    });
    expect(await reservasCuadran([p.varianteId])).toEqual([]);
  });

  it("bitácora en renglones, comprobantes y compensaciones; compensaciones y devoluciones no se borran", async () => {
    const p = await crearPedidoPrueba();
    await enTransaccion(async (tx) => {
      await tx.query("update public.pedido_items set detalles_empaque = 'Caja golpeada' where pedido_id = $1", [p.id]);
      const comp = (
        await tx.query("insert into public.comprobantes (pago_id, archivo_url) values ($1, $2) returning id", [
          p.pagoId,
          `bitacora/${p.pagoId}.png`,
        ])
      ).rows[0].id;
      await tx.query("update public.pagos set estado = 'aprobado' where id = $1", [p.pagoId]);
      const k = (
        await tx.query("select public._crear_compensacion($1, 'cancelacion_con_pago', '{reembolso}', 1, 0) as id", [
          p.id,
        ])
      ).rows[0].id;
      const dev = (
        await tx.query(
          `insert into public.devoluciones (pedido_id, tipo, avisado_en, origen_aviso)
           values ($1, 'defecto', now(), 'whatsapp') returning id`,
          [p.id],
        )
      ).rows[0].id;
      const { rows } = await tx.query(
        `select tabla, count(*)::int as n from public.auditoria_pedidos
          where registro_id = any ($1::uuid[]) or registro_id in (select id from public.pedido_items where pedido_id = $2)
          group by tabla order by tabla`,
        [[comp, k, dev], p.id],
      );
      expect(rows.map((r) => r.tabla)).toEqual(["compensaciones", "comprobantes", "devoluciones", "pedido_items"]);
      expect(await errorSql(tx, "delete from public.compensaciones where id = $1", [k])).toMatch(
        /REGISTRO_LEGAL_INMUTABLE/,
      );
      expect(await errorSql(tx, "delete from public.devoluciones where id = $1", [dev])).toMatch(
        /REGISTRO_LEGAL_INMUTABLE/,
      );
    });
  });

  it("la tienda web vieja sigue cobrando contra entrega y el service role no pasa por la matriz", async () => {
    const ce = await crearPedidoPrueba({ metodo: "contra_entrega" });
    const r = await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: ce.id });
    expect(r.error, r.error?.message).toBeNull();
    // El correo nuevo conserva la MARCA para que limpiarTodo() lo encuentre.
    const u = await admin()
      .from("pedidos")
      .update({ estado: "entregado", email: `${MARCA}-otra@saskesita.test` })
      .eq("id", ce.id);
    expect(u.error, u.error?.message).toBeNull();
  });
});

/**
 * 3b · Rechazar una ronda de comprobantes y cerrarla sin aviso (spec pedido
 * confiable §1.3, §3.6; A.5 COH-19 y «Pago tardío»).
 *
 * El rechazo es de la revisión, no del pago: el pago sigue pendiente, conserva
 * su reserva y recibe 48 h más. «monto_incompleto» dice cuánto falta y no gasta
 * intento. «Cerrar sin aviso» solo es para casos sin dinero recibido.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import {
  avisosDePedido,
  cancelarComo,
  comprobantesDe,
  envejecerPedido,
  pagoDe,
  pedidoDe,
  pedir,
  rondaDe,
  sql,
} from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const HORA = 3_600_000;

describe.skipIf(!HAY_DB)("3b · rechazar_revision y cerrar_revision_sin_aviso", () => {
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

  const rechazar = async (
    quien: UsuarioPrueba,
    pagoId: string,
    extra: Record<string, unknown> = {},
    ids?: string[],
  ) =>
    quien.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: ids ?? (await rondaDe(pagoId)),
      p_motivo: "El monto no coincide con el pedido",
      ...extra,
    });

  it("rechaza toda la ronda: el pedido vuelve a pendiente_pago, el plazo pasa a 48 h y la reserva se queda", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);
    await conComprobante(p.pagoId);
    await conComprobante(p.pagoId); // «Agregar otro comprobante»: la ronda tiene dos
    await envejecerPedido(p.id, 40); // le quedaban 8 h

    const r = await rechazar(aux, p.pagoId);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, intentos_restantes: 2 });

    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    const comps = await comprobantesDe(p.pagoId);
    expect(comps.map((c) => c.estado_revision)).toEqual(["rechazado", "rechazado"]);
    expect(comps[0].motivo_rechazo).toBe("El monto no coincide con el pedido");
    const pago = await pagoDe(p.pagoId);
    expect(pago.estado).toBe("pendiente");
    expect((Date.parse(String(pago.vence_en)) - Date.now()) / HORA).toBeGreaterThan(47.5);
    expect(await inventarioDe(v.varianteId), "rechazar no libera la reserva").toEqual({
      stock_actual: 5,
      stock_reservado: 2,
    });
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.clave_idem).toBe(`rech:${p.pagoId}:1`);
    expect(aviso?.datos).toMatchObject({ pago_id: p.pagoId, intentos_restantes: 2 });
  });

  it("es idempotente y detecta que la ronda cambió", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const viejos = await rondaDe(p.pagoId);
    expect((await rechazar(aux, p.pagoId, {}, viejos)).error).toBeNull();

    const otra = await rechazar(aux, p.pagoId, {}, viejos);
    expect(otra.error, otra.error?.message).toBeNull();
    expect(otra.data).toEqual({ ok: false, ya_revisado: true });

    await conComprobante(p.pagoId); // ronda 2
    const cambio = await rechazar(aux, p.pagoId, {}, viejos);
    expect(cambio.error?.message ?? "").toContain("REVISION_CAMBIO");
  });

  it("valida el motivo y el tipo de rechazo", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    for (const extra of [
      { p_motivo: "No" },
      { p_tipo: "otra_cosa" },
      { p_tipo: "monto_incompleto" },
      { p_tipo: "monto_incompleto", p_faltante: 0 },
    ]) {
      const r = await rechazar(aux, p.pagoId, extra);
      expect(r.error?.message ?? "", JSON.stringify(extra)).toContain("MOTIVO_INVALIDO");
    }
  });

  it("monto_incompleto dice cuánto falta y no gasta intento (A.5, COH-19)", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);

    const r = await rechazar(aux, p.pagoId, {
      p_motivo: "Llegaron $450 de $600",
      p_tipo: "monto_incompleto",
      p_faltante: 150,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, intentos_restantes: 3 });
    const [c] = await comprobantesDe(p.pagoId);
    expect(c).toMatchObject({ estado_revision: "rechazado", tipo_rechazo: "monto_incompleto" });
    expect(Number(c.faltante)).toBe(150);
    const aviso = (await avisosDePedido(p.id)).find((a) => a.tipo === "comprobante_rechazado");
    expect(aviso?.datos).toMatchObject({ faltante: 150, intentos_restantes: 3 });
  });

  it("en un pago tardío solo rechaza y avisa: el pedido sigue cancelado y el plazo no cambia", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await cancelarComo(p.id, "plazo");
    await conComprobante(p.pagoId);
    const antes = (await pagoDe(p.pagoId)).vence_en;

    expect((await rechazar(aux, p.pagoId)).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    expect((await pagoDe(p.pagoId)).vence_en).toBe(antes);
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "comprobante_rechazado")).toBe(true);
  });

  it("el saldo de una preventa rechazado regresa el pedido a preventa_anticipo", async () => {
    const pv = await crearVariante({ precio: 1000, stock: 0, esPreventa: true });
    const p = await pedir([{ variante_id: pv.varianteId, cantidad: 1 }]);
    await sql("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [p.id]);
    const [saldo] = await sql<{ id: string }>(
      `insert into public.pagos(pedido_id, tipo, monto, estado, concepto, vence_en)
       values ($1, 'transferencia_manual', 500, 'pendiente', 'saldo', now() + interval '7 days') returning id`,
      [p.id],
    );
    await conComprobante(saldo.id);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");

    expect((await rechazar(aux, saldo.id)).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
  });

  it("almacén no puede rechazar", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const r = await rechazar(almacen, p.pagoId);
    expect(r.error?.message ?? "").toContain("ROL_INSUFICIENTE");
  });

  it("cerrar sin aviso: solo la administradora, con motivo de lista; archiva la ronda sin correo", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(p.pagoId);
    const cerrar = (quien: UsuarioPrueba, motivo: string) =>
      quien.sb.rpc("cerrar_revision_sin_aviso", {
        p_pago_id: p.pagoId,
        p_motivo: motivo,
        p_nota: "Es el mismo comprobante del pedido anterior",
      });

    expect((await cerrar(aux, "duplicado")).error?.message ?? "").toContain("ROL_INSUFICIENTE");
    expect((await cerrar(jefa, "otro")).error?.message ?? "").toContain("MOTIVO_INVALIDO");
    const ok = await cerrar(jefa, "duplicado");
    expect(ok.error, ok.error?.message).toBeNull();

    const [c] = await comprobantesDe(p.pagoId);
    expect(c.estado_revision).toBe("archivado");
    expect(String(c.motivo_rechazo)).toContain("duplicado");
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "comprobante_rechazado")).toBe(false);
    expect((await cerrar(jefa, "duplicado")).data).toEqual({ ok: false, ya_revisado: true });
  });
});

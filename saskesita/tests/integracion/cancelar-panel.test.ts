/**
 * 3b · Cancelar desde el panel con compensación (spec pedido confiable §3.6
 * «Cancelaciones»; A.1.3; A.5 COH-21 y COH-13; §9.6 «Total»).
 *
 *   - sin pagos: se cancela sin compensación (auxiliar o administradora);
 *   - con pagos aprobados: solo la administradora, y nace cancelacion_con_pago
 *     por Bp según el destino: ofrecer_eleccion, credito o reembolso (los dos
 *     últimos con la elección de la clienta registrada) o fuera_del_sitio;
 *   - con una ronda abierta: COMPROBANTE_POR_REVISAR;
 *   - _caida_total con Ks > 0 devuelve solo S − Ks (sin doble saldo).
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import {
  avisosDePedido, compensacionesDe, crearPedidoMercadoPago, idsDe, pedidoDe, pedir, revertido, sql,
} from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo, payloadPedido } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const HORA = 3_600_000;
const MOTIVO = "La pieza llegó dañada del proveedor";
/** CLABE de prueba con dígito verificador correcto (mismo algoritmo que validacion.ts:57). */
const CLABE = "002180001234567896";
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
const CONSTANCIA = {
  medio: "whatsapp",
  fecha: HOY,
  telefono_coincide: true,
  nota: "Lo confirmó por WhatsApp desde su número",
};

describe.skipIf(!HAY_DB)("3b · cancelar_pedido_panel y _caida_total", () => {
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

  const cancelar = (quien: UsuarioPrueba, pedidoId: string, extra: Record<string, unknown> = {}) =>
    quien.sb.rpc("cancelar_pedido_panel", { p_pedido_id: pedidoId, p_motivo: MOTIVO, ...extra });

  /** Pedido de contado de 1 pieza, pagado por transferencia (comprobante + validar_pago). */
  async function pagado(
    precio: number,
    opts: { sb?: SupabaseClient; email?: string; usarSaldo?: boolean } = {},
  ) {
    const v = await crearVariante({ precio, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], opts);
    await conComprobante(p.pagoId);
    const r = await jefa.sb.rpc("validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    expect(r.error, r.error?.message).toBeNull();
    return { ...p, varianteId: v.varianteId };
  }

  it("sin pagos: la auxiliar cancela, se libera la reserva y no nace compensación; repetir no hace nada", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }]);

    const r = await cancelar(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, compensacion_id: null });
    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "panel",
      motivo_cancelacion: MOTIVO,
    });
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await compensacionesDe(p.id)).toHaveLength(0);
    expect((await cancelar(aux, p.id)).data).toEqual({ ok: true, ya_cancelado: true });
  }, 120_000);

  it("valida el motivo y el destino, y no cancela con una ronda abierta", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const enRevision = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await conComprobante(enRevision.pagoId);
    expect((await cancelar(aux, enRevision.id)).error?.message ?? "").toContain("COMPROBANTE_POR_REVISAR");

    const q = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    expect((await cancelar(aux, q.id, { p_motivo: "no" })).error?.message ?? "").toContain("MOTIVO_INVALIDO");
    expect((await cancelar(aux, q.id, { p_destino: "otro" })).error?.message ?? "").toContain("MOTIVO_INVALIDO");
  }, 120_000);

  it("con pago aprobado: solo la administradora; ofrece elegir por Bp y avisa", async () => {
    const p = await pagado(600);
    expect((await cancelar(aux, p.id)).error?.message ?? "").toContain("ROL_INSUFICIENTE");

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({
      causa: "cancelacion_con_pago",
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    expect(Number(c.monto_de_pago), "600 + 200 de envío").toBe(800);
    expect(r.data).toMatchObject({ ok: true, compensacion_id: c.id, destino: "ofrecer_eleccion" });
    const avisos = await avisosDePedido(p.id);
    expect(avisos.some((a) => a.tipo === "compensacion_ofrecida" && a.clave_idem === `comp_of:${c.id}`)).toBe(true);
    expect(await inventarioDe(p.varianteId), "repone lo vendido").toEqual({ stock_actual: 5, stock_reservado: 0 });
  }, 120_000);

  it("destino credito: exige la elección registrada y emite el saldo a favor", async () => {
    const clienta = await crearUsuario();
    const p = await pagado(400, { sb: clienta.sb, email: clienta.email });
    for (const mala of [
      null,
      { ...CONSTANCIA, telefono_coincide: false },
      { ...CONSTANCIA, nota: "ok" },
      { ...CONSTANCIA, medio: "paloma" },
      { ...CONSTANCIA, fecha: "2999-01-01" },
    ]) {
      const r = await cancelar(jefa, p.id, { p_destino: "credito", p_constancia: mala });
      expect(r.error?.message ?? "", JSON.stringify(mala)).toContain("CONSTANCIA_REQUERIDA");
    }

    const r = await cancelar(jefa, p.id, { p_destino: "credito", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "credito_emitido", opcion_elegida: "credito", elegido_por: "tienda_whatsapp" });
    expect(c.constancia).toMatchObject({ medio: "whatsapp", telefono_coincide: true });
    const [s] = await sql<{ monto: string }>("select monto::text as monto from public.saldos_a_favor where id = $1", [
      c.saldo_id,
    ]);
    expect(s.monto).toBe("600.00");
  }, 120_000);

  it("destino reembolso: exige CLABE válida; queda por transferir con 24 h de espera", async () => {
    const p = await pagado(400);
    const conClabe = { ...CONSTANCIA, clabe: CLABE, titular: "Ana López", banco: "Banamex" };
    const mala = await cancelar(jefa, p.id, {
      p_destino: "reembolso",
      p_constancia: { ...conClabe, clabe: "002180001234567890" },
    });
    expect(mala.error?.message ?? "").toContain("CONSTANCIA_REQUERIDA");

    const r = await cancelar(jefa, p.id, { p_destino: "reembolso", p_constancia: conClabe });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso", medio_devolucion: "transferencia" });
    expect(Number(c.monto_transferir)).toBe(600);
    expect((Date.parse(String(c.disponible_desde)) - Date.now()) / HORA).toBeCloseTo(24, 0);
    expect(c.transferir_antes_de).not.toBeNull();
    expect(c.constancia, "la CLABE no se copia a la constancia").not.toHaveProperty("clabe");
    const [cta] = await sql(
      "select clabe, clabe_ultimos4 from public.compensacion_cuentas where compensacion_id = $1",
      [c.id],
    );
    expect(cta).toEqual({ clabe: CLABE, clabe_ultimos4: "7896" });
    expect((await avisosDePedido(p.id)).some((a) => a.tipo === "reembolso_registrado")).toBe(true);
  }, 120_000);

  it("D12: si todo lo pagado entró por Mercado Pago, el reembolso sale por Mercado Pago y no pide CLABE", async () => {
    const v = await crearVariante({ precio: 400, stock: 5 });
    const mp = await idsDe(await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])));
    const ok = await DB.rpc("confirmar_pago_externo", { p_numero: mp.numero, p_referencia: `mp-d12-${mp.id}` });
    expect(ok.error, ok.error?.message).toBeNull();
    const t = await pagado(400);
    // Campo calculado de PostgREST, como lo leen 3i y 3j.
    const medio = async (id: string) =>
      (await jefa.sb.from("pedidos").select("reembolso_por").eq("id", id).single()).data?.reembolso_por;
    expect(await medio(mp.id)).toBe("mercadopago");
    expect(await medio(t.id)).toBe("transferencia");

    const r = await cancelar(jefa, mp.id, { p_destino: "reembolso", p_constancia: CONSTANCIA });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(mp.id);
    expect(c).toMatchObject({ estado: "por_transferir", opcion_elegida: "reembolso", medio_devolucion: "mercadopago" });
    expect(
      await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [c.id]),
      "sin CLABE",
    ).toHaveLength(0);
  }, 120_000);

  it("destino fuera_del_sitio: exige nota y referencia y queda transferido", async () => {
    const p = await pagado(400);
    const sinRef = await cancelar(jefa, p.id, {
      p_destino: "fuera_del_sitio",
      p_constancia: { nota: "Le transferí desde la banca en línea" },
    });
    expect(sinRef.error?.message ?? "").toContain("CONSTANCIA_REQUERIDA");

    const r = await cancelar(jefa, p.id, {
      p_destino: "fuera_del_sitio",
      p_constancia: { nota: "Le transferí desde la banca en línea", referencia: "SPEI-778812" },
    });
    expect(r.error, r.error?.message).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c).toMatchObject({ estado: "transferido", referencia: "SPEI-778812" });
    expect(Number(c.monto_transferir)).toBe(600);
  }, 120_000);

  it("una contra entrega cobrada en efectivo agrega la opción efectivo (COH-13)", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });
    const cobro = await jefa.sb.rpc("registrar_pago_efectivo", { p_pedido_id: p.id });
    expect(cobro.error, cobro.error?.message).toBeNull();

    expect((await cancelar(jefa, p.id)).error).toBeNull();
    const [c] = await compensacionesDe(p.id);
    expect(c.opciones).toEqual(["reembolso", "credito", "efectivo"]);
    expect(Number(c.monto_de_pago)).toBe(300);
  }, 120_000);

  it("con saldo ya comprometido (Ks > 0) devuelve solo S − Ks, nunca S completo (§9.6)", async () => {
    const clienta = await crearUsuario();
    const { error } = await DB.from("saldos_a_favor").insert({
      cliente_id: clienta.clienteId,
      monto: 300,
      origen: "otro",
      estado: "disponible",
    });
    expect(error, error?.message).toBeNull();
    const p = await pagado(400, { sb: clienta.sb, email: clienta.email, usarSaldo: true });
    expect(Number(p.respuesta.saldo_aplicado), "600: 300 de saldo y 300 pagados").toBe(300);
    // Una compensación viva que ya usa 100 del saldo del pedido.
    await sql(
      `select public._crear_compensacion($1::uuid, 'proveedor', array['credito'], 0, 100,
                                         null::uuid, null::uuid[], 'esperando_eleccion', 'Ks de prueba')`,
      [p.id],
    );

    const r = await cancelar(jefa, p.id);
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedidoDe(p.id)).credito_devuelto).toBe(true);
    const repuesto = await sql<{ monto: string }>(
      "select monto::text as monto from public.saldos_a_favor where pedido_origen_id = $1 and origen = 'otro'",
      [p.id],
    );
    expect(repuesto.map((s) => s.monto)).toEqual(["200.00"]);
    const total = (await compensacionesDe(p.id)).find((c) => c.causa === "cancelacion_con_pago");
    expect(Number(total?.monto_de_pago)).toBe(300);
  }, 120_000);

  it("_caida_total deja el origen que recibe, aunque cancelar_pedido (intacta) lo marque 'panel'", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // Como la llamará 3d (cancelar_preventa_renglones), con la sesión de la dueña.
    const fila = await revertido(async (c) => {
      await c.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify({ sub: jefa.userId, role: "authenticated" }),
      ]);
      await c.query("select public._caida_total($1::uuid, 'proveedor', 'El proveedor no surtió')", [p.id]);
      const { rows } = await c.query("select estado, cancelado_origen from public.pedidos where id = $1", [p.id]);
      return rows[0];
    });
    expect(fila).toEqual({ estado: "cancelado", cancelado_origen: "proveedor" });
  }, 120_000);

  it("un pedido entregado no se cancela aquí (solo con la devolución, T20)", async () => {
    const p = await pagado(400);
    await sql("update public.pedidos set estado = 'entregado' where id = $1", [p.id]);
    expect((await cancelar(jefa, p.id)).error?.message ?? "").toContain("PEDIDO_ESTADO_NO_VALIDABLE");
  }, 120_000);

  it("una contra entrega de legado en logística sin cobrar libera su reserva al cancelarse", async () => {
    const v = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 2 }], { metodo: "contra_entrega", cp: "39300" });
    await sql("update public.pedidos set estado = 'en_preparacion' where id = $1", [p.id]); // tipo #1005

    const r = await cancelar(aux, p.id);
    expect(r.error, r.error?.message).toBeNull();
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 5, stock_reservado: 0 });
    expect(await compensacionesDe(p.id)).toHaveLength(0);
  }, 120_000);
});

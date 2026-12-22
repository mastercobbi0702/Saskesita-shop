/**
 * Integridad de las reservas al cancelar y al vencer (migración 0033).
 *
 * `cancelar_pedido` decidía si un pedido estaba pagado MIRANDO SU ESTADO, y
 * trataba `preventa_anticipo` como no pagado. Pero un carrito que mezcla una
 * preventa con piezas de stock, pagado por transferencia, queda justo en
 * `preventa_anticipo` DESPUÉS de cobrarse, con sus piezas de stock ya vendidas.
 * Al cancelarlo, liberaba otra vez una reserva ya liberada —comiéndose la de
 * otra clienta: sobreventa— y nunca reponía esas piezas. Lo mismo con una
 * transferencia rechazada que luego se cancela o vence.
 *
 * La regla correcta no mira el estado sino los PAGOS: un pedido sostiene su
 * reserva solo si está abierto y ningún pago suyo se aprobó (ya se vendió) ni se
 * rechazó (ya se liberó). Lo vendido se repone siempre, por sus movimientos.
 *
 * Lo encontró el arnés de carga al añadir la invariante fuerte de reservas.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  limpiarTodo,
  payloadPedido,
} from "../helpers/siembra";
import { conComprobante, rechazoDeLegado, rpcComoPersonal, vencerHastaCancelar } from "../helpers/pedido-confiable";
import { envejecerPedido, rondaDe } from "../helpers/pedido-y-pago";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("Reservas: cancelar y vencer sin liberar de más (0033)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Crea un pedido por RPC y devuelve su id y el id de su pago. */
  async function pedir(
    items: { variante_id: string; cantidad: number }[],
    metodo = "transferencia_manual",
  ) {
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido(items, { metodo, cp: "39300" }),
    });
    expect(r.error, r.error?.message).toBeNull();
    const { data: p } = await DB.from("pedidos")
      .select("id")
      .eq("numero", (r.data as { numero: string }).numero)
      .single();
    const { data: pago } = await DB.from("pagos")
      .select("id")
      .eq("pedido_id", p!.id)
      .single();
    return { id: p!.id as string, pagoId: pago!.id as string };
  }

  it("cancelar una compra PAGADA que mezcla preventa y stock repone las piezas y respeta reservas ajenas", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const preventa = await crearVariante({
      precio: 1000,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });

    // Carrito mixto por transferencia: 2 piezas de stock + 1 preventa.
    const mixto = await pedir([
      { variante_id: pieza.varianteId, cantidad: 2 },
      { variante_id: preventa.varianteId, cantidad: 1 },
    ]);
    // Otra clienta aparta 1 pieza del mismo producto.
    const ajeno = await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]);
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 3,
    });

    // Se cobra el mixto: sus 2 piezas se VENDEN y queda en preventa_anticipo.
    await conComprobante(mixto.pagoId);
    await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: mixto.pagoId, aprobar: true });
    const { data: tras } = await DB.from("pedidos")
      .select("estado")
      .eq("id", mixto.id)
      .single();
    expect(tras!.estado).toBe("preventa_anticipo");
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 3,
      stock_reservado: 1, // solo la del pedido ajeno
    });

    // Se cancela el mixto: sus 2 piezas VUELVEN y la reserva ajena se respeta.
    const c = await rpcComoPersonal(jefa, "cancelar_pedido", {
      p_pedido_id: mixto.id,
      p_motivo: "La clienta canceló",
    });
    expect(c.error, c.error?.message).toBeNull();
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
    void ajeno;
  }, 120_000);

  it("cancelar un pedido con la transferencia RECHAZADA no se come la reserva de otra clienta", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const rechazado = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]); // ajeno

    // Un rechazo del sistema anterior (antes de 0036) ya liberó la reserva y
    // regresó el pedido a pendiente_pago; desde 0036 ya no se puede rechazar.
    await rechazoDeLegado(rechazado.pagoId);
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });

    // Cancelarlo después NO debe volver a liberar.
    await rpcComoPersonal(jefa, "cancelar_pedido", {
      p_pedido_id: rechazado.id,
      p_motivo: "Comprobante inválido",
    });
    expect(await inventarioDe(pieza.varianteId), "la reserva ajena sigue").toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
  }, 120_000);

  it("cancelar un pedido con el comprobante RECHAZADO libera su reserva una sola vez", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const rechazado = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]); // ajeno

    // 0036: rechazar la ronda NO libera la reserva (la clienta tiene 48 h más).
    await conComprobante(rechazado.pagoId);
    const r = await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: rechazado.pagoId,
      p_comprobante_ids: await rondaDe(rechazado.pagoId),
      p_motivo: "Comprobante inválido",
    });
    expect(r.error, r.error?.message).toBeNull();
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 3,
    });

    // Cancelarlo libera sus 2 piezas; cancelarlo otra vez no libera de más.
    for (let i = 0; i < 2; i++) {
      await rpcComoPersonal(jefa, "cancelar_pedido", {
        p_pedido_id: rechazado.id,
        p_motivo: "Comprobante inválido",
      });
    }
    expect(await inventarioDe(pieza.varianteId), "la reserva ajena sigue").toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
  }, 120_000);

  it("el vencimiento de 48 h tampoco vuelve a liberar la reserva de una transferencia rechazada", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const rechazado = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]); // ajeno

    await rechazoDeLegado(rechazado.pagoId); // dato de legado (antes de 0036)
    const hace = new Date(Date.now() - 3 * 24 * 3600 * 1000).toISOString();
    await DB.from("pedidos").update({ creado_en: hace }).eq("id", rechazado.id);

    await vencerHastaCancelar(rechazado.id);

    const { data: ped } = await DB.from("pedidos")
      .select("estado")
      .eq("id", rechazado.id)
      .single();
    expect(ped!.estado, "el pedido vencido sí se cancela").toBe("cancelado");
    expect(await inventarioDe(pieza.varianteId), "la reserva ajena sigue").toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
  }, 120_000);

  it("tras un rechazo por ronda, el vencimiento libera la reserva una sola vez", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const rechazado = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await pedir([{ variante_id: pieza.varianteId, cantidad: 1 }]); // ajeno

    await conComprobante(rechazado.pagoId);
    const r = await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: rechazado.pagoId,
      p_comprobante_ids: await rondaDe(rechazado.pagoId),
      p_motivo: "Comprobante inválido",
    });
    expect(r.error, r.error?.message).toBeNull();
    // 0036: el plazo nuevo vive en el pago; 49 h después ya pasó.
    await envejecerPedido(rechazado.id, 49);

    // Hasta que se cancele y una vez más: la segunda vuelta ya no libera nada.
    await vencerHastaCancelar(rechazado.id);
    const lib = await DB.rpc("liberar_reservas_vencidas");
    expect(lib.error, lib.error?.message).toBeNull();

    const { data: ped } = await DB.from("pedidos")
      .select("estado")
      .eq("id", rechazado.id)
      .single();
    expect(ped!.estado, "el pedido vencido sí se cancela").toBe("cancelado");
    expect(await inventarioDe(pieza.varianteId), "la reserva ajena sigue").toEqual({
      stock_actual: 5,
      stock_reservado: 1,
    });
  }, 120_000);

  it("(control) cancelar un pedido sin pagar sigue liberando su reserva", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: p.id, p_motivo: "x" });
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 0,
    });
  }, 120_000);

  it("(control) cancelar un pedido de contado pagado sigue reponiendo su stock una sola vez", async () => {
    const pieza = await crearVariante({ precio: 300, stock: 5 });
    const p = await pedir([{ variante_id: pieza.varianteId, cantidad: 2 }]);
    await conComprobante(p.pagoId);
    await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: p.pagoId, aprobar: true });
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: p.id, p_motivo: "x" });
    await rpcComoPersonal(jefa, "cancelar_pedido", { p_pedido_id: p.id, p_motivo: "x" }); // idempotente
    expect(await inventarioDe(pieza.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 0,
    });
  }, 120_000);
});

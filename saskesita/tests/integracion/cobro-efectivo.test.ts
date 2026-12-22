/**
 * Cobro en efectivo (contra entrega) de punta a punta — migración 0033.
 *
 * Antes, un pedido contra entrega no se podía cerrar: `validar_pago` rechaza
 * todo lo que no sea transferencia y nunca existió otra vía, así que el pedido
 * se quedaba en pendiente_pago. Y la tarea de 24 h lo cancelaba solo, antes de
 * poder quedar con la clienta en el punto de entrega.
 *
 * Estas pruebas fijan el botón "Pagado" (`registrar_pago_efectivo`) y las tres
 * reglas que lo acompañan: 7 días de apartado, preventas solo por transferencia
 * y que un anticipo solo se abone como saldo si de verdad se cobró.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearAdmin,
  crearUsuario,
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
import { conComprobante, rpcComoPersonal, vencerHastaCancelar } from "../helpers/pedido-confiable";
import { crearPedidoMercadoPago, envejecerPedido } from "../helpers/pedido-y-pago";
import { vencerUno } from "../helpers/preventas";

const HAY_DB = credencialesPresentes();
const DB = admin();

async function pedido(numero: string) {
  const { data } = await DB.from("pedidos")
    .select("id, numero, estado")
    .eq("numero", numero)
    .single();
  return data as { id: string; numero: string; estado: string };
}

async function pagosDe(pedidoId: string) {
  const { data } = await DB.from("pagos")
    .select("tipo, estado")
    .eq("pedido_id", pedidoId);
  return (data ?? []) as { tipo: string; estado: string }[];
}

async function puntosDe(clienteId: string): Promise<number> {
  const { data } = await DB.from("cuenta_puntos")
    .select("puntos")
    .eq("cliente_id", clienteId)
    .maybeSingle();
  return Number(data?.puntos ?? 0);
}

/** Envejece un pedido y su pago (0036: el plazo vive en el pago). */
async function envejecer(pedidoId: string, dias: number) {
  await envejecerPedido(pedidoId, dias * 24);
}

describe.skipIf(!HAY_DB)("Cobro en efectivo contra entrega (0033)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Una clienta pide contra entrega en Acapulco (queda en pendiente_pago). */
  async function pedirContraEntrega(
    comprador: UsuarioPrueba | null,
    { precio = 850, stock = 10, cantidad = 1 } = {},
  ) {
    const v = await crearVariante({ precio, stock });
    const sb = comprador ? comprador.sb : anonimo();
    const r = await sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad }], {
        metodo: "contra_entrega",
        cp: "39300",
        ...(comprador ? { email: comprador.email } : {}),
      }),
    });
    expect(r.error, r.error?.message).toBeNull();
    return { v, ...(await pedido((r.data as { numero: string }).numero)) };
  }

  it("'Pagado' cierra el cobro: pago aprobado, pedido pagado y la reserva pasa a venta", async () => {
    const p = await pedirContraEntrega(null, { stock: 10, cantidad: 2 });
    expect(p.estado).toBe("pendiente_pago");
    expect(await inventarioDe(p.v.varianteId)).toEqual({
      stock_actual: 10,
      stock_reservado: 2,
    });

    const r = await rpcComoPersonal(jefa, "registrar_pago_efectivo", {
      p_pedido_id: p.id,
    });
    expect(r.error, r.error?.message).toBeNull();

    expect((await pedido(p.numero)).estado).toBe("pagado");
    expect(await pagosDe(p.id)).toEqual([
      { tipo: "contra_entrega", estado: "aprobado" },
    ]);
    // Las 2 piezas apartadas se vuelven venta: 10 → 8 y la reserva a 0.
    expect(await inventarioDe(p.v.varianteId)).toEqual({
      stock_actual: 8,
      stock_reservado: 0,
    });
    const { data: movs } = await DB.from("movimientos_inventario")
      .select("delta, motivo")
      .eq("pedido_id", p.id);
    expect(movs).toEqual([{ delta: -2, motivo: "venta_web" }]);
  }, 120_000);

  it("los puntos de la clienta llegan con el cobro, no antes", async () => {
    const clienta = await crearUsuario();
    const p = await pedirContraEntrega(clienta, { precio: 850 });
    expect(await puntosDe(clienta.clienteId!), "sin cobrar no hay puntos").toBe(0);

    await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: p.id });
    expect(await puntosDe(clienta.clienteId!), "floor(850 / 100)").toBe(8);
  }, 120_000);

  it("presionar 'Pagado' dos veces no descuenta doble ni duplica puntos", async () => {
    const clienta = await crearUsuario();
    const p = await pedirContraEntrega(clienta, { precio: 850, stock: 5 });

    await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: p.id });
    const segunda = await rpcComoPersonal(jefa, "registrar_pago_efectivo", {
      p_pedido_id: p.id,
    });
    expect(segunda.error, segunda.error?.message).toBeNull();
    expect((segunda.data as { ya_pagado?: boolean }).ya_pagado).toBe(true);

    expect(await inventarioDe(p.v.varianteId)).toEqual({
      stock_actual: 4,
      stock_reservado: 0,
    });
    expect(await puntosDe(clienta.clienteId!)).toBe(8);
  }, 120_000);

  it("tras 'Pagado' siguen los flujos normales hasta entregado, sin más cobros", async () => {
    const clienta = await crearUsuario();
    const p = await pedirContraEntrega(clienta, { precio: 850, stock: 5 });
    await rpcComoPersonal(jefa, "registrar_pago_efectivo", { p_pedido_id: p.id });

    // El panel avanza el pedido con un update directo (ver acciones-envios).
    for (const estado of ["en_preparacion", "enviado", "entregado"]) {
      const u = await DB.from("pedidos").update({ estado }).eq("id", p.id);
      expect(u.error, u.error?.message).toBeNull();
    }
    expect((await pedido(p.numero)).estado).toBe("entregado");
    expect(await inventarioDe(p.v.varianteId), "el stock no se toca otra vez").toEqual({
      stock_actual: 4,
      stock_reservado: 0,
    });
    expect(await puntosDe(clienta.clienteId!), "los puntos no se duplican").toBe(8);
  }, 120_000);

  it("un pedido cancelado NO se revive con 'Pagado'", async () => {
    const p = await pedirContraEntrega(null, { stock: 5 });
    const c = await rpcComoPersonal(jefa, "cancelar_pedido", {
      p_pedido_id: p.id,
      p_motivo: "La clienta no se presentó",
    });
    expect(c.error, c.error?.message).toBeNull();

    const r = await rpcComoPersonal(jefa, "registrar_pago_efectivo", {
      p_pedido_id: p.id,
    });
    expect(r.error?.message ?? "").toContain("PEDIDO_CANCELADO");
    expect((await pedido(p.numero)).estado).toBe("cancelado");
    expect(await inventarioDe(p.v.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 0,
    });
  }, 120_000);

  it("'Pagado' solo aplica a contra entrega: una transferencia se rechaza", async () => {
    const v = await crearVariante({ precio: 850, stock: 5 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
    });
    const p = await pedido((r.data as { numero: string }).numero);

    const cobro = await rpcComoPersonal(jefa, "registrar_pago_efectivo", {
      p_pedido_id: p.id,
    });
    expect(cobro.error?.message ?? "").toContain("METODO_NO_ES_EFECTIVO");
    expect((await pedido(p.numero)).estado).toBe("pendiente_pago");
  }, 120_000);

  it("solo el personal puede registrar un cobro", async () => {
    const p = await pedirContraEntrega(null);
    const clienta = await crearUsuario();

    const deClienta = await rpcComoPersonal(clienta, "registrar_pago_efectivo", {
      p_pedido_id: p.id,
    });
    expect(deClienta.error?.message ?? "").toContain("NO_AUTORIZADO");

    const deAnonimo = await anonimo().rpc("registrar_pago_efectivo", {
      p_pedido_id: p.id,
    });
    expect(deAnonimo.error, "un visitante no puede ni invocarla").not.toBeNull();

    expect((await pedido(p.numero)).estado).toBe("pendiente_pago");
  }, 120_000);

  it("contra entrega aparta 72 h; las transferencias vencen a las 48 h", async () => {
    const aDosDias = await pedirContraEntrega(null, { stock: 5 });
    const aOchoDias = await pedirContraEntrega(null, { stock: 5 });
    const v = await crearVariante({ precio: 850, stock: 5 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
    });
    const transferencia = await pedido((r.data as { numero: string }).numero);

    await envejecer(aDosDias.id, 2);
    await envejecer(aOchoDias.id, 8);
    await envejecer(transferencia.id, 3);

    // Los dos: si otra corrida de liberar_reservas_vencidas tiene tomado uno (SKIP LOCKED), se espera.
    await vencerHastaCancelar(aOchoDias.id, transferencia.id);

    expect(
      (await pedido(aDosDias.numero)).estado,
      "a los 2 días la clienta aún puede recoger",
    ).toBe("pendiente_pago");
    expect((await pedido(aOchoDias.numero)).estado, "a los 8 días se cae").toBe(
      "cancelado",
    );
    expect(await inventarioDe(aOchoDias.v.varianteId), "y libera su pieza").toEqual({
      stock_actual: 5,
      stock_reservado: 0,
    });
    expect((await pedido(transferencia.numero)).estado).toBe("cancelado");
  }, 120_000);

  it("una preventa no admite contra entrega, ni siquiera mezclada con contado", async () => {
    const preventa = await crearVariante({
      precio: 1200,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });
    const contado = await crearVariante({ precio: 850, stock: 5 });

    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido(
        [
          { variante_id: contado.varianteId, cantidad: 1 },
          { variante_id: preventa.varianteId, cantidad: 1 },
        ],
        { metodo: "contra_entrega", cp: "39300" },
      ),
    });
    expect(r.error?.message ?? "").toContain("PREVENTA_SIN_CONTRA_ENTREGA");
    // Todo se deshace: el contado del mismo carrito no quedó apartado.
    expect(await inventarioDe(contado.varianteId)).toEqual({
      stock_actual: 5,
      stock_reservado: 0,
    });
  }, 120_000);

  it("al vencer una preventa, el anticipo solo se abona si de verdad se cobró", async () => {
    const pagada = await crearUsuario();
    const sinPagar = await crearUsuario();
    const v = await crearVariante({
      precio: 1000,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });

    // Anticipo COBRADO: transferencia con comprobante, validada por la dueña.
    const r1 = await pagada.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: pagada.email,
      }),
    });
    const p1 = await pedido((r1.data as { numero: string }).numero);
    const { data: pago1 } = await DB.from("pagos")
      .select("id")
      .eq("pedido_id", p1.id)
      .single();
    await conComprobante(pago1!.id as string);
    await rpcComoPersonal(jefa, "validar_pago", { p_pago_id: pago1!.id, aprobar: true });

    // Anticipo NUNCA cobrado: desde la 0036 una preventa por Mercado Pago nace
    // en pendiente_pago con 24 h para pagar (mapa §2.3), ya no en
    // preventa_anticipo, así que vencer_anticipos nunca la ve.
    const r2 = await crearPedidoMercadoPago(
      payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: sinPagar.email,
      }),
      sinPagar.userId,
    );
    const p2 = await pedido(r2.numero);
    expect(p2.estado, "espera su pago como cualquier compra").toBe("pendiente_pago");

    // La pieza llega (0036: la llegada aparta contra el inventario), se marca lista
    // y la clienta no liquida: su plazo de saldo venció hace 8 días.
    await DB.from("inventario").update({ stock_actual: 1 }).eq("variante_id", v.varianteId);
    const lista = await jefa.sb.rpc("marcar_preventa_lista", { p_pedido_id: p1.id });
    expect(lista.error, lista.error?.message).toBeNull();
    const hace = new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString();
    await DB.from("pagos").update({ vence_en: hace }).eq("pedido_id", p1.id).eq("concepto", "saldo");
    // B7: el vencimiento de ESTOS pedidos (vencerUno), no el proceso global, que también cancelaba
    // lo que otras suites tenían a medio probar en paralelo (preventa-revertir-pena).
    const { data: saldoP1 } = await DB.from("pagos")
      .select("id")
      .eq("pedido_id", p1.id)
      .eq("concepto", "saldo")
      .single();
    expect(await vencerUno(p1.id, saldoP1!.id as string)).toBe("vencido");
    expect(await vencerUno(p2.id, null), "vencer no toca una compra sin pago").toBe("omitido");

    expect((await pedido(p1.numero)).estado).toBe("cancelado");
    expect((await pedido(p2.numero)).estado, "vencer no toca una compra sin pago").toBe(
      "pendiente_pago",
    );

    const saldo = async (pedidoId: string) =>
      (
        await DB.from("saldos_a_favor")
          .select("monto")
          .eq("pedido_origen_id", pedidoId)
      ).data ?? [];
    const pagadoP1 = (
      (await DB.from("pagos").select("monto, estado").eq("pedido_id", p1.id))
        .data ?? []
    )
      .filter((p) => p.estado === "aprobado")
      .reduce((a, p) => a + Number(p.monto), 0);
    expect(pagadoP1, "el anticipo se cobró").toBeGreaterThan(0);
    // 0036: lo cobrado vuelve por la compensación no_liquidado (saldo a favor que no caduca).
    const comps = async (pedidoId: string) =>
      (await DB.from("compensaciones").select("monto_de_pago, monto_de_saldo").eq("pedido_id", pedidoId))
        .data ?? [];
    expect(
      (await comps(p1.id)).map((c) => Number(c.monto_de_pago) + Number(c.monto_de_saldo)),
      "lo cobrado se abona completo como saldo",
    ).toEqual([pagadoP1]);
    expect(await comps(p2.id), "el que nunca se cobró NO se regala").toHaveLength(0);
    expect(await saldo(p2.id)).toHaveLength(0);
  }, 180_000);
});

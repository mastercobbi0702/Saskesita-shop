/**
 * Los puntos se ganan al PAGAR, no al pedir (migración 0031).
 *
 * Antes, `crear_pedido` acreditaba floor(subtotal/100) puntos en cuanto se CREABA
 * el pedido, aunque nunca se pagara, y nada los revertía. `canjear_puntos` los
 * convierte 1:1 en saldo a favor, así que cualquier clienta registrada podía
 * fabricarse saldo apartando pedidos que no pagaba.
 *
 * Estas pruebas fijan la regla nueva por todos los caminos de dinero: pago
 * aprobado, rechazado, cancelación, canje previo a una cancelación, preventa con
 * anticipo y liquidación, invitadas y el tope de cantidad en el servidor.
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
  limpiarTodo,
  payloadPedido,
} from "../helpers/siembra";
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { rondaDe } from "../helpers/pedido-y-pago";

const HAY_DB = credencialesPresentes();
const DB = admin();

/** Saldo de puntos de una clienta (sin fila = 0). */
async function puntosDe(clienteId: string): Promise<number> {
  const { data } = await DB.from("cuenta_puntos")
    .select("puntos")
    .eq("cliente_id", clienteId)
    .maybeSingle();
  return Number(data?.puntos ?? 0);
}

/** Movimientos de puntos ligados a un pedido. */
async function movimientosDe(pedidoId: string) {
  const { data } = await DB.from("movimientos_puntos")
    .select("delta, motivo")
    .eq("pedido_id", pedidoId)
    .order("creado_en");
  return (data ?? []) as { delta: number; motivo: string }[];
}

/** Id, número y estado del pedido a partir de su número. */
async function pedido(numero: string) {
  const { data } = await DB.from("pedidos")
    .select("id, numero, estado")
    .eq("numero", numero)
    .single();
  return data as { id: string; numero: string; estado: string };
}

/** Último pago pendiente del pedido (el que la admin valida). */
async function pagoPendiente(pedidoId: string): Promise<string> {
  const { data } = await DB.from("pagos")
    .select("id")
    .eq("pedido_id", pedidoId)
    .eq("estado", "pendiente")
    .order("creado_en", { ascending: false })
    .limit(1)
    .single();
  return data!.id as string;
}

describe.skipIf(!HAY_DB)("Puntos: se ganan al pagar, no al pedir (0031)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Una clienta registrada aparta un pedido por transferencia (sin pagar). */
  async function apartar(cliente: UsuarioPrueba, precio = 850, cantidad = 1) {
    const v = await crearVariante({ precio, stock: 10 });
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad }], {
        email: cliente.email,
      }),
    });
    expect(r.error, r.error?.message).toBeNull();
    const d = r.data as { numero: string; puntos_por_ganar: number };
    return { ...d, ...(await pedido(d.numero)) };
  }

  it("apartar un pedido sin pagarlo ya NO da puntos (la fuga)", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente);

    expect(p.estado).toBe("pendiente_pago");
    expect(await puntosDe(cliente.clienteId!), "sin pago no hay puntos").toBe(0);
    expect(await movimientosDe(p.id)).toHaveLength(0);
  }, 120_000);

  it("crear_pedido informa cuántos puntos ganará, sin acreditarlos", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente, 850);

    expect(p.puntos_por_ganar, "floor(850 / 100)").toBe(8);
    expect(await puntosDe(cliente.clienteId!)).toBe(0);
  }, 120_000);

  it("los puntos llegan al validar el pago, y avanzar el pedido no los duplica", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente, 850);

    await conComprobante(await pagoPendiente(p.id));
    const r = await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: true,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedido(p.numero)).estado).toBe("pagado");
    expect(await puntosDe(cliente.clienteId!)).toBe(8);

    // El panel avanza el pedido con un update directo: no debe volver a sumar.
    for (const estado of ["en_preparacion", "enviado", "entregado"]) {
      const u = await DB.from("pedidos").update({ estado }).eq("id", p.id);
      expect(u.error, u.error?.message).toBeNull();
    }
    expect(await puntosDe(cliente.clienteId!), "sigue en 8").toBe(8);

    const movs = await movimientosDe(p.id);
    expect(movs).toHaveLength(1);
    expect(movs[0]).toEqual({ delta: 8, motivo: `Compra ${p.numero}` });
  }, 120_000);

  it("rechazar el comprobante no da puntos (0036: el panel viejo ya no rechaza transferencias)", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente);
    await conComprobante(await pagoPendiente(p.id));

    const r = await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: false,
    });
    expect(r.error?.message ?? "").toContain("RECHAZO_SOLO_POR_COMPROBANTE");
    expect((await pedido(p.numero)).estado).toBe("por_validar");
    expect(await puntosDe(cliente.clienteId!)).toBe(0);
  }, 120_000);

  it("rechazar la ronda (0036) tampoco da puntos", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente);
    const pagoId = await pagoPendiente(p.id);
    await conComprobante(pagoId);

    // 0036: el rechazo es de la ronda; el pago sigue pendiente.
    const r = await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: "No se ve la referencia",
    });
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedido(p.numero)).estado).toBe("pendiente_pago");
    expect(await puntosDe(cliente.clienteId!)).toBe(0);
  }, 120_000);

  it("cancelar un pedido ya pagado revierte sus puntos", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente, 850);
    await conComprobante(await pagoPendiente(p.id));
    await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: true,
    });
    expect(await puntosDe(cliente.clienteId!)).toBe(8);

    const c = await rpcComoPersonal(jefa, "cancelar_pedido", {
      p_pedido_id: p.id,
      p_motivo: "Prueba de reversión de puntos",
    });
    expect(c.error, c.error?.message).toBeNull();

    expect(await puntosDe(cliente.clienteId!), "vuelve a 0").toBe(0);
    const movs = await movimientosDe(p.id);
    expect(movs.map((m) => m.delta)).toEqual([8, -8]);
    expect(movs[1].motivo).toBe(`Cancelación ${p.numero}`);
  }, 120_000);

  it("cancelar un pedido que nunca se pagó no mueve puntos", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente);

    await rpcComoPersonal(jefa, "cancelar_pedido", {
      p_pedido_id: p.id,
      p_motivo: "Nunca pagó",
    });
    expect(await puntosDe(cliente.clienteId!)).toBe(0);
    expect(await movimientosDe(p.id), "ni otorgar ni revertir").toHaveLength(0);
  }, 120_000);

  it("si ya canjeó los puntos y el pedido se cancela, queda en deuda y no puede volver a canjear", async () => {
    const cliente = await crearUsuario();
    const p = await apartar(cliente, 850);
    await conComprobante(await pagoPendiente(p.id));
    await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: true,
    });

    const canje = await cliente.sb.rpc("canjear_puntos", { p_puntos: 8 });
    expect(canje.error, canje.error?.message).toBeNull();
    expect(await puntosDe(cliente.clienteId!)).toBe(0);

    await rpcComoPersonal(jefa, "cancelar_pedido", {
      p_pedido_id: p.id,
      p_motivo: "Canjeó y luego canceló",
    });
    expect(
      await puntosDe(cliente.clienteId!),
      "la deuda queda registrada",
    ).toBe(-8);

    const otra = await cliente.sb.rpc("canjear_puntos", { p_puntos: 1 });
    expect(otra.error?.message ?? "").toContain("PUNTOS_INSUFICIENTES");
  }, 120_000);

  it("preventa: el anticipo NO da puntos; liquidar el saldo sí", async () => {
    const cliente = await crearUsuario();
    const v = await crearVariante({
      precio: 1200,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
      }),
    });
    expect(r.error, r.error?.message).toBeNull();
    const p = await pedido((r.data as { numero: string }).numero);

    // Se cobra el anticipo: el pedido queda en preventa_anticipo, SIN puntos.
    await conComprobante(await pagoPendiente(p.id));
    await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: true,
    });
    expect((await pedido(p.numero)).estado).toBe("preventa_anticipo");
    expect(
      await puntosDe(cliente.clienteId!),
      "un anticipo no es el pago completo",
    ).toBe(0);

    // Llega la pieza: entra al inventario (validar_pago_saldo la descuenta al
    // liquidar y exige que exista físicamente), y la clienta liquida el saldo.
    const repone = await DB.from("inventario")
      .update({ stock_actual: 1 })
      .eq("variante_id", v.varianteId);
    expect(repone.error, repone.error?.message).toBeNull();
    expect(
      (await jefa.sb.rpc("marcar_preventa_lista", { p_pedido_id: p.id })).error,
    ).toBeNull();
    expect(
      (await cliente.sb.rpc("crear_pago_saldo_preventa", { p_pedido_id: p.id }))
        .error,
    ).toBeNull();
    await conComprobante(await pagoPendiente(p.id));
    const s = await rpcComoPersonal(jefa, "validar_pago_saldo", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: true,
    });
    expect(s.error, s.error?.message).toBeNull();

    expect((await pedido(p.numero)).estado).toBe("pagado");
    expect(await puntosDe(cliente.clienteId!), "floor(1200 / 100)").toBe(12);
  }, 180_000);

  it("el ataque original ya no funciona: 99 piezas de preventa sin pagar no dan saldo", async () => {
    const cliente = await crearUsuario();
    const v = await crearVariante({
      precio: 1200,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 99 }], {
        email: cliente.email,
      }),
    });
    // 0034: el ataque ni siquiera crea el pedido — el tope de 20 piezas por
    // pedido lo frena en la puerta (antes nacía y había que confiar en que el
    // disparador de puntos no lo premiara). Con la regla vieja daba 1,188 puntos.
    expect(r.error?.message ?? "").toContain("LIMITE_PIEZAS_EXCEDIDO");
    expect(await puntosDe(cliente.clienteId!)).toBe(0);

    const { count } = await DB.from("saldos_a_favor")
      .select("*", { count: "exact", head: true })
      .eq("cliente_id", cliente.clienteId!);
    expect(count, "no se generó ningún saldo a favor").toBe(0);
  }, 120_000);

  it("el servidor rechaza más de 99 piezas por renglón", async () => {
    const cliente = await crearUsuario();
    const v = await crearVariante({
      precio: 100,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 100 }], {
        email: cliente.email,
      }),
    });
    expect(r.error?.message ?? "").toContain("CANTIDAD_EXCEDIDA");
  }, 120_000);

  it("una compra como invitada nunca genera puntos, ni al pagarse", async () => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
    });
    expect(r.error, r.error?.message).toBeNull();
    const p = await pedido((r.data as { numero: string }).numero);

    await conComprobante(await pagoPendiente(p.id));
    await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: await pagoPendiente(p.id),
      aprobar: true,
    });
    expect((await pedido(p.numero)).estado).toBe("pagado");
    expect(await movimientosDe(p.id)).toHaveLength(0);
  }, 120_000);
});

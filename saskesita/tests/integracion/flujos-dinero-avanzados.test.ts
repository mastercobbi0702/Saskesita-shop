/**
 * Flujos de DINERO que la suite no cubría (bloque A del análisis comparativo).
 *
 * Todos existen en el código pero nunca se ejercitaban, y todos tocan dinero o
 * inventario, así que un fallo aquí cuesta ventas o descuadra la caja:
 *
 *  1. Saldo a favor aplicado en el checkout (`usar_saldo`).
 *  2. Canje de puntos de lealtad (`canjear_puntos`).
 *  3. Umbral de ENVÍO GRATIS ($5,000) y su frontera exacta.
 *  4. CONCURRENCIA real por la última pieza (valida el `FOR UPDATE`).
 *  5. Expiración de reservas a 48 h (`liberar_reservas_vencidas`).
 *  6. Liquidación completa de una PREVENTA (anticipo → lista → saldo).
 *
 * Se SALTAN sin Supabase local.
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
import { conComprobante, rpcComoPersonal } from "../helpers/pedido-confiable";
import { envejecerPedido } from "../helpers/pedido-y-pago";

const HAY_DB = credencialesPresentes();
const DB = admin();

/** Crea saldo a favor disponible (origen_saldo solo admite 'anticipo_no_liquidado'|'otro'). */
async function darSaldo(clienteId: string, monto: number): Promise<void> {
  const { error } = await DB.from("saldos_a_favor").insert({
    cliente_id: clienteId,
    monto,
    origen: "otro",
    estado: "disponible",
  });
  if (error) throw new Error(`darSaldo: ${error.message}`);
}

describe.skipIf(!HAY_DB)("Flujos de dinero avanzados", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  // ── 1. SALDO A FAVOR ────────────────────────────────────────────────────
  it("aplica el saldo a favor y reduce lo que se paga hoy", async () => {
    const cliente = await crearUsuario();
    const v = await crearVariante({ precio: 1000, stock: 5 });
    await darSaldo(cliente.clienteId!, 300);

    const sinSaldo = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
        usarSaldo: false,
      }),
    });
    expect(sinSaldo.error, sinSaldo.error?.message).toBeNull();

    const conSaldo = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
        usarSaldo: true,
      }),
    });
    expect(conSaldo.error, conSaldo.error?.message).toBeNull();

    const base = sinSaldo.data as { a_pagar_hoy: number; total: number };
    const conDto = conSaldo.data as { a_pagar_hoy: number; total: number };

    // El saldo NO cambia el total del pedido: reduce lo que se cobra hoy.
    expect(conDto.total).toBe(base.total);
    expect(
      conDto.a_pagar_hoy,
      "el saldo a favor debe reducir el cobro de hoy",
    ).toBeLessThan(base.a_pagar_hoy);
    expect(base.a_pagar_hoy - conDto.a_pagar_hoy).toBeCloseTo(300, 2);
  }, 120_000);

  it("nunca aplica más saldo del disponible ni deja el cobro negativo", async () => {
    const cliente = await crearUsuario();
    const v = await crearVariante({ precio: 150, stock: 3 });
    await darSaldo(cliente.clienteId!, 99999); // saldo enorme

    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
        usarSaldo: true,
      }),
    });
    expect(r.error, r.error?.message).toBeNull();
    const d = r.data as { a_pagar_hoy: number };
    expect(d.a_pagar_hoy, "el cobro no puede ser negativo").toBeGreaterThanOrEqual(0);
  }, 120_000);

  // ── 2. PUNTOS DE LEALTAD ────────────────────────────────────────────────
  it("canjear puntos exige saldo suficiente y descuenta lo canjeado", async () => {
    const cliente = await crearUsuario();

    // Sin puntos: debe rechazar.
    const sinPuntos = await cliente.sb.rpc("canjear_puntos", { p_puntos: 100 });
    expect(sinPuntos.error?.message ?? "").toMatch(
      /PUNTOS_INSUFICIENTES|SIN_CLIENTE/,
    );

    // Con puntos: canje válido.
    await DB.from("cuenta_puntos").upsert(
      { cliente_id: cliente.clienteId!, puntos: 500 },
      { onConflict: "cliente_id" },
    );
    const ok = await cliente.sb.rpc("canjear_puntos", { p_puntos: 200 });
    expect(ok.error, ok.error?.message).toBeNull();

    const { data } = await DB.from("cuenta_puntos")
      .select("puntos")
      .eq("cliente_id", cliente.clienteId!)
      .single();
    expect(data?.puntos, "deben quedar 300 puntos").toBe(300);

    // Cantidad inválida.
    const negativo = await cliente.sb.rpc("canjear_puntos", { p_puntos: -5 });
    expect(negativo.error?.message ?? "").toMatch(/PUNTOS_INVALIDOS/);
  }, 120_000);

  // ── 3. ENVÍO GRATIS ─────────────────────────────────────────────────────
  it("cobra envío por debajo del umbral y lo regala al alcanzarlo", async () => {
    // Umbral fijado por asegurarConfig: $5,000.
    const barato = await crearVariante({ precio: 1000, stock: 10 });
    const caro = await crearVariante({ precio: 5000, stock: 10 });

    const debajo = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: barato.varianteId, cantidad: 1 }]),
    });
    expect(debajo.error, debajo.error?.message).toBeNull();
    expect(
      (debajo.data as { envio: number }).envio,
      "debajo del umbral SÍ se cobra envío",
    ).toBeGreaterThan(0);

    const justo = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: caro.varianteId, cantidad: 1 }]),
    });
    expect(justo.error, justo.error?.message).toBeNull();
    expect(
      (justo.data as { envio: number }).envio,
      "al alcanzar $5,000 el envío es gratis",
    ).toBe(0);
  }, 120_000);

  // ── 4. CONCURRENCIA: la última pieza ────────────────────────────────────
  it("con la ÚLTIMA pieza y 8 compradores simultáneos, solo uno gana", async () => {
    const v = await crearVariante({ precio: 500, stock: 1 });

    // 8 pedidos disparados a la vez por la misma unidad.
    const intentos = await Promise.all(
      Array.from({ length: 8 }, () =>
        anonimo().rpc("crear_pedido", {
          payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
        }),
      ),
    );

    const exitosos = intentos.filter((r) => !r.error).length;
    const fallidos = intentos.filter((r) => r.error).length;

    expect(exitosos, "exactamente UN pedido debe ganar la última pieza").toBe(1);
    expect(fallidos).toBe(7);

    // Y el inventario debe reflejar exactamente una reserva, sin negativos.
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_reservado).toBe(1);
    expect(inv.stock_actual - inv.stock_reservado).toBe(0);
  }, 180_000);

  // ── 5. EXPIRACIÓN DE RESERVAS A 48 H ────────────────────────────────────
  it("libera la reserva de un pedido sin pagar con más de 48 h", async () => {
    const v = await crearVariante({ precio: 400, stock: 2 });
    const r = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }]),
    });
    expect(r.error, r.error?.message).toBeNull();
    const numero = (r.data as { numero: string }).numero;

    expect((await inventarioDe(v.varianteId)).stock_reservado).toBe(2);

    // 0036: el plazo vive en el pago; se envejecen 49 h el pedido y su pago.
    const { data: ped, error: eUp } = await DB.from("pedidos")
      .select("id")
      .eq("numero", numero)
      .single();
    expect(eUp, eUp?.message).toBeNull();
    await envejecerPedido(ped!.id as string, 49);

    const { error } = await DB.rpc("liberar_reservas_vencidas");
    expect(error, error?.message).toBeNull();

    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_reservado, "la reserva vencida debe liberarse").toBe(0);
    expect(inv.stock_actual, "el stock físico no cambia al liberar").toBe(2);
  }, 180_000);

  // ── 6. PREVENTA COMPLETA: anticipo → lista → liquidación ────────────────
  it("liquida una preventa: cobra anticipo, se marca lista y se paga el saldo", async () => {
    const cliente = await crearUsuario();
    const v = await crearVariante({
      precio: 2000,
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
    const d = r.data as {
      numero: string;
      total: number;
      a_pagar_hoy: number;
      saldo_posterior: number;
    };

    // Anticipo del 50%: hoy se cobra la mitad del producto (más envío).
    expect(d.saldo_posterior, "debe quedar saldo pendiente").toBeGreaterThan(0);
    expect(d.a_pagar_hoy).toBeLessThan(d.total);

    const { data: ped } = await DB.from("pedidos")
      .select("id, estado")
      .eq("numero", d.numero)
      .single();
    const pedidoId = ped!.id as string;

    // Antes de estar lista, NO se puede liquidar.
    const prematuro = await cliente.sb.rpc("crear_pago_saldo_preventa", {
      p_pedido_id: pedidoId,
    });
    expect(prematuro.error?.message ?? "").toMatch(
      /PREVENTA_NO_LISTA|PEDIDO_NO_LIQUIDABLE/,
    );

    // El pedido solo pasa a `preventa_anticipo` cuando el ANTICIPO se cobra:
    // la admin valida la transferencia del anticipo.
    const { data: pago } = await DB.from("pagos")
      .select("id")
      .eq("pedido_id", pedidoId)
      .limit(1)
      .single();
    await conComprobante(pago!.id as string);
    const cobro = await rpcComoPersonal(jefa, "validar_pago", {
      p_pago_id: pago!.id as string,
      aprobar: true,
    });
    expect(cobro.error, cobro.error?.message).toBeNull();

    const { data: tras } = await DB.from("pedidos")
      .select("estado")
      .eq("id", pedidoId)
      .single();
    expect(
      tras?.estado,
      "con el anticipo cobrado el pedido queda en preventa_anticipo",
    ).toBe("preventa_anticipo");

    // 0036: la llegada aparta la pieza contra el inventario, así que primero entra.
    const repone = await DB.from("inventario")
      .update({ stock_actual: 1 })
      .eq("variante_id", v.varianteId);
    expect(repone.error, repone.error?.message).toBeNull();

    // La admin marca la preventa como lista…
    const lista = await jefa.sb.rpc("marcar_preventa_lista", {
      p_pedido_id: pedidoId,
    });
    expect(lista.error, lista.error?.message).toBeNull();

    // …y ahora sí se genera el pago del saldo.
    const saldo = await cliente.sb.rpc("crear_pago_saldo_preventa", {
      p_pedido_id: pedidoId,
    });
    expect(saldo.error, saldo.error?.message).toBeNull();
  }, 180_000);

  it("un cliente NO puede liquidar la preventa de otro", async () => {
    const dueno = await crearUsuario();
    const intruso = await crearUsuario();
    const v = await crearVariante({
      precio: 1200,
      stock: 0,
      esPreventa: true,
      anticipoPct: 50,
    });

    const r = await dueno.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: dueno.email,
      }),
    });
    expect(r.error, r.error?.message).toBeNull();
    const { data: ped } = await DB.from("pedidos")
      .select("id")
      .eq("numero", (r.data as { numero: string }).numero)
      .single();

    const ajeno = await intruso.sb.rpc("crear_pago_saldo_preventa", {
      p_pedido_id: ped!.id as string,
    });
    expect(
      ajeno.error?.message ?? "",
      "no debe poder tocar el pedido de otro",
    ).toMatch(/PEDIDO_NO_PROPIO|PREVENTA_NO_LISTA|PEDIDO_NO_LIQUIDABLE/);
  }, 180_000);
});

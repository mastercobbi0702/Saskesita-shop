/**
 * Pruebas de INTEGRACIÓN del ciclo de PREVENTA (QA-04/QA-10) contra la Supabase
 * LOCAL. Cubren el flujo de dinero de punta a punta de una preventa y los jobs
 * temporales (cron) de vencimiento y liberación de reservas:
 *
 *   crear_pedido (anticipo) → validar_pago (anticipo) → marcar_preventa_lista →
 *   crear_pago_saldo_preventa → validar_pago_saldo (liquidación) → pagado.
 *
 *   vencer_anticipos_preventa()  — preventa lista no liquidada a tiempo → cancelada
 *                                  + saldo a favor del anticipo.
 *   liberar_reservas_vencidas()  — pedido sin pagar > 48 h → reserva liberada.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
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
  pagoDePedido,
  payloadPedido,
} from "../helpers/siembra";
import { conComprobante } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();
const usuarios: string[] = [];

/** Devuelve el id e info de un pedido por número (con service_role). */
async function pedidoPorNumero(numero: string) {
  const { data } = await admin()
    .from("pedidos")
    .select("id, estado, preventa_lista_en, cliente_id")
    .eq("numero", numero)
    .single();
  return data!;
}

describe.skipIf(!HAY_DB)("Integración · ciclo de preventa", () => {
  let adminUser: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    adminUser = await crearAdmin();
    usuarios.push(adminUser.userId);
  });

  afterAll(async () => {
    await limpiarTodo(usuarios);
  });

  it("crear_pedido de preventa cobra solo el anticipo y deja el saldo pendiente", async () => {
    const v = await crearVariante({
      precio: 1000,
      stock: 10,
      esPreventa: true,
      anticipoPct: 50,
    });
    const { data, error } = await adminUser.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: adminUser.email,
      }),
    });
    expect(error).toBeNull();
    expect(data.tiene_preventa).toBe(true);
    // anticipo 50% = 500; a_pagar_hoy = anticipo(500) + envío(200); saldo = 500.
    expect(Number(data.a_pagar_hoy)).toBe(700);
    expect(Number(data.saldo_posterior)).toBe(500);
    // La preventa NO reserva stock (no hay stock al momento).
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_reservado).toBe(0);
  });

  it("recorre el ciclo completo hasta 'pagado' y descuenta el stock al liquidar", async () => {
    const cliente = await crearUsuario();
    usuarios.push(cliente.userId);
    const v = await crearVariante({
      precio: 1000,
      stock: 10,
      esPreventa: true,
      anticipoPct: 50,
    });

    // 1) El cliente crea la preventa (0036: nace en pendiente_pago, esperando su anticipo).
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
      }),
    });
    const pedido = await pedidoPorNumero(r.data.numero);

    // 2) El admin valida el ANTICIPO → el pedido pasa a 'preventa_anticipo'.
    const anticipo = await pagoDePedido(r.data.numero);
    await conComprobante(anticipo!.id);
    await adminUser.sb.rpc("validar_pago", {
      p_pago_id: anticipo!.id,
      aprobar: true,
    });
    expect((await pedidoPorNumero(r.data.numero)).estado).toBe(
      "preventa_anticipo",
    );

    // 3) El admin marca la preventa como lista (llegó el producto).
    const listo = await adminUser.sb.rpc("marcar_preventa_lista", {
      p_pedido_id: pedido.id,
    });
    expect(listo.error).toBeNull();

    // 4) El cliente genera el pago del SALDO.
    const saldo = await cliente.sb.rpc("crear_pago_saldo_preventa", {
      p_pedido_id: pedido.id,
    });
    expect(saldo.error).toBeNull();
    expect(Number(saldo.data.monto)).toBe(500);

    // 5) El admin valida el saldo → liquidado: estado 'pagado' y stock descontado.
    await conComprobante(saldo.data.pago_id);
    const val = await adminUser.sb.rpc("validar_pago_saldo", {
      p_pago_id: saldo.data.pago_id,
      aprobar: true,
    });
    expect(val.error).toBeNull();
    expect((await pedidoPorNumero(r.data.numero)).estado).toBe("pagado");
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_actual).toBe(9); // 10 - 1 al liquidar
  });

  it("crear_pago_saldo_preventa rechaza si la preventa no está marcada lista", async () => {
    const cliente = await crearUsuario();
    usuarios.push(cliente.userId);
    const v = await crearVariante({
      precio: 1000,
      stock: 10,
      esPreventa: true,
      anticipoPct: 50,
    });
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
      }),
    });
    const pedido = await pedidoPorNumero(r.data.numero);
    const anticipo = await pagoDePedido(r.data.numero);
    await conComprobante(anticipo!.id);
    await adminUser.sb.rpc("validar_pago", {
      p_pago_id: anticipo!.id,
      aprobar: true,
    });
    // Sin marcar_preventa_lista → no se puede liquidar.
    const saldo = await cliente.sb.rpc("crear_pago_saldo_preventa", {
      p_pedido_id: pedido.id,
    });
    expect(saldo.error?.message ?? "").toContain("PREVENTA_NO_LISTA");
  });

  it("vencer_anticipos_preventa cancela una preventa lista no liquidada y abona el anticipo como saldo a favor", async () => {
    const cliente = await crearUsuario();
    usuarios.push(cliente.userId);
    const v = await crearVariante({
      precio: 1000,
      stock: 10,
      esPreventa: true,
      anticipoPct: 50,
    });
    const r = await cliente.sb.rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        email: cliente.email,
      }),
    });
    const pedido = await pedidoPorNumero(r.data.numero);
    const anticipo = await pagoDePedido(r.data.numero);
    await conComprobante(anticipo!.id);
    await adminUser.sb.rpc("validar_pago", {
      p_pago_id: anticipo!.id,
      aprobar: true,
    });
    await adminUser.sb.rpc("marcar_preventa_lista", { p_pedido_id: pedido.id });

    // Antigüedad: la marcamos lista hace 10 días (el corte es 7 días).
    const hace10dias = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await admin()
      .from("pedidos")
      .update({ preventa_lista_en: hace10dias })
      .eq("id", pedido.id);

    const venc = await admin().rpc("vencer_anticipos_preventa");
    expect(venc.error).toBeNull();
    expect((await pedidoPorNumero(r.data.numero)).estado).toBe("cancelado");

    const { data: saldos } = await admin()
      .from("saldos_a_favor")
      .select("monto, origen, estado")
      .eq("cliente_id", cliente.clienteId);
    // 0034: se abona como saldo TODO lo pagado (anticipo + envío si lo hubo),
    // no un monto fijo. Lo comparamos contra lo realmente cobrado.
    const pagado = (
      (await admin().from("pagos").select("monto, estado").eq("pedido_id", pedido.id))
        .data ?? []
    )
      .filter((p) => p.estado === "aprobado")
      .reduce((a, p) => a + Number(p.monto), 0);
    expect(
      (saldos ?? []).some(
        (s) =>
          Number(s.monto) === pagado &&
          s.origen === "anticipo_no_liquidado" &&
          s.estado === "disponible",
      ),
      `se abona lo pagado (${pagado}) como saldo a favor`,
    ).toBe(true);
  });

  it("liberar_reservas_vencidas libera la reserva de un pedido sin pagar de más de 48 h", async () => {
    const v = await crearVariante({ precio: 200, stock: 10 });
    const r = await admin().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 3 }]),
    });
    // Nota: este pedido es de invitado (service_role) y reserva 3 unidades.
    expect((await inventarioDe(v.varianteId)).stock_reservado).toBe(3);

    const pedido = await pedidoPorNumero(r.data.numero);
    const hace3dias = new Date(Date.now() - 3 * 86_400_000).toISOString();
    await admin()
      .from("pedidos")
      .update({ creado_en: hace3dias })
      .eq("id", pedido.id);

    const lib = await admin().rpc("liberar_reservas_vencidas");
    expect(lib.error).toBeNull();
    const inv = await inventarioDe(v.varianteId);
    expect(inv.stock_reservado).toBe(0); // reserva liberada
    expect(inv.stock_actual).toBe(10); // nunca se descontó
    expect((await pedidoPorNumero(r.data.numero)).estado).toBe("cancelado");
  });
});

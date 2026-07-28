/**
 * Pruebas de INTEGRACIÓN de `revertir_pago_externo` (migración 0028, hallazgo
 * C-008) contra la Supabase LOCAL.
 *
 * Verifica el ciclo de reembolso/contracargo de un pago de Mercado Pago: tras
 * confirmar el pago (stock descontado), la reversión REPONE el stock, marca el
 * pago 'rechazado' y el pedido 'cancelado', y es idempotente (una segunda
 * notificación del mismo reembolso no repone dos veces).
 *
 * Se SALTA si no hay credenciales (CI sin Docker).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  asegurarConfig,
  crearVariante,
  inventarioDe,
  payloadPedido,
  limpiarTodo,
} from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

/** Lee estado del pedido y de su pago MP. */
async function estados(numero: string): Promise<{
  pedido: string;
  pago: string;
}> {
  const { data: ped } = await admin()
    .from("pedidos")
    .select("id, estado")
    .eq("numero", numero)
    .single();
  const { data: pago } = await admin()
    .from("pagos")
    .select("estado")
    .eq("pedido_id", (ped as { id: string }).id)
    .eq("tipo", "mercadopago")
    .single();
  return {
    pedido: (ped as { estado: string }).estado,
    pago: (pago as { estado: string }).estado,
  };
}

describe.skipIf(!HAY_DB)("Integración · reembolso MP (0028 · C-008)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  });
  afterAll(async () => {
    await limpiarTodo();
  });

  it("revierte un pago aprobado: repone stock, pago 'rechazado', pedido 'cancelado'", async () => {
    const v = await crearVariante({ precio: 850, stock: 10 });

    // Compra con Mercado Pago (queda 'pendiente_pago', reserva 1 unidad).
    const { data } = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }], {
        metodo: "mercadopago",
      }),
    });
    const numero = (data as { numero: string }).numero;

    // El webhook confirma el pago: la reserva pasa a VENTA (stock 10 → 9).
    await admin().rpc("confirmar_pago_externo", {
      p_numero: numero,
      p_referencia: "PAY-1",
    });
    const invPagado = await inventarioDe(v.varianteId);
    expect(invPagado.stock_actual).toBe(9);
    expect((await estados(numero)).pedido).toBe("pagado");

    // Reembolso: revierte. El stock vuelve a 10, el pago se rechaza y el pedido
    // se cancela.
    const { data: rev, error } = await admin().rpc("revertir_pago_externo", {
      p_numero: numero,
      p_referencia: "PAY-1",
    });
    expect(error).toBeNull();
    expect((rev as { ok: boolean }).ok).toBe(true);

    const invRevertido = await inventarioDe(v.varianteId);
    expect(invRevertido.stock_actual).toBe(10);
    const e = await estados(numero);
    expect(e.pago).toBe("rechazado");
    expect(e.pedido).toBe("cancelado");
  });

  it("es idempotente: una segunda reversión no repone stock de más", async () => {
    const v = await crearVariante({ precio: 850, stock: 10 });
    const { data } = await anonimo().rpc("crear_pedido", {
      payload: payloadPedido([{ variante_id: v.varianteId, cantidad: 2 }], {
        metodo: "mercadopago",
      }),
    });
    const numero = (data as { numero: string }).numero;
    await admin().rpc("confirmar_pago_externo", {
      p_numero: numero,
      p_referencia: "PAY-2",
    });

    await admin().rpc("revertir_pago_externo", {
      p_numero: numero,
      p_referencia: "PAY-2",
    });
    const primera = await inventarioDe(v.varianteId);
    expect(primera.stock_actual).toBe(10);

    // Segunda notificación del mismo reembolso: no-op.
    const { data: segunda } = await admin().rpc("revertir_pago_externo", {
      p_numero: numero,
      p_referencia: "PAY-2",
    });
    expect((segunda as { ya_revertido?: boolean }).ya_revertido).toBe(true);
    const invFinal = await inventarioDe(v.varianteId);
    expect(invFinal.stock_actual).toBe(10); // NO 12
  });

  it("solo el service_role puede revertir (anon/cliente no)", async () => {
    const { error } = await anonimo().rpc("revertir_pago_externo", {
      p_numero: "SK-00001",
      p_referencia: "x",
    });
    expect(error).not.toBeNull(); // permiso denegado
  });
});

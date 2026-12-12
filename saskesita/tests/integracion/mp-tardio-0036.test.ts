/**
 * 3b · B11 · Mercado Pago después de «Cancelar mi compra» (decisión D11 del
 * usuario, 2026-11-29; mapa §2.3).
 *
 *   - cancelado por la clienta + pago de MP → no reactiva: el pago queda
 *     aprobado como pago tardío y nace la compensación pago_tardio;
 *   - la segunda notificación del mismo pago no duplica nada y sigue tardía;
 *   - cancelado por vencimiento (plazo) + pago de MP → la regla de 0034:
 *     reactiva si hay piezas.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import {
  avisosDePedido, cancelarComo, compensacionesDe, crearPedidoMercadoPago, idsDe, pagoDe, pedidoDe,
} from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo, payloadPedido } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

describe.skipIf(!HAY_DB)("3b · confirmar_pago_externo con la clienta que ya canceló (D11)", () => {
  beforeAll(async () => {
    await asegurarConfig();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  async function compraMp(precio = 500) {
    const v = await crearVariante({ precio, stock: 5 });
    const p = await idsDe(
      await crearPedidoMercadoPago(payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }])),
    );
    return { ...p, varianteId: v.varianteId };
  }

  const confirmar = (numero: string, ref: string) =>
    DB.rpc("confirmar_pago_externo", { p_numero: numero, p_referencia: ref });

  it("cancelado por la clienta + pago de MP: no reactiva y crea el pago tardío", async () => {
    const p = await compraMp();
    await cancelarComo(p.id, "clienta");
    const antes = await inventarioDe(p.varianteId);

    const r = await confirmar(p.numero, `mp-d11-${p.id}`);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toMatchObject({ ok: true, tardio: true });

    expect(await pedidoDe(p.id)).toMatchObject({
      estado: "cancelado",
      cancelado_origen: "clienta",
      requiere_reembolso: true,
    });
    const pago = await pagoDe(p.pagoId);
    expect(pago).toMatchObject({ estado: "aprobado", referencia_externa: `mp-d11-${p.id}` });
    const comps = await compensacionesDe(p.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({
      causa: "pago_tardio",
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
      pago_id: p.pagoId,
    });
    expect(Number(comps[0].monto_de_pago)).toBe(Number(pago.monto));
    expect((r.data as { compensacion_id: string }).compensacion_id).toBe(comps[0].id);
    const tipos = (await avisosDePedido(p.id)).map((a) => a.tipo);
    expect(tipos).toEqual(expect.arrayContaining(["compensacion_ofrecida", "tienda_pago_tardio"]));
    expect(await inventarioDe(p.varianteId), "no toca el inventario").toEqual(antes);

    // Mercado Pago puede notificar dos veces el mismo pago.
    const otra = await confirmar(p.numero, `mp-d11-${p.id}`);
    expect(otra.data).toMatchObject({ ok: true, ya_aprobado: true, tardio: true });
    expect(await compensacionesDe(p.id)).toHaveLength(1);
  }, 120_000);

  it("cancelado por vencimiento + pago de MP: aplica la regla actual (reactiva si hay piezas)", async () => {
    const p = await compraMp();
    await cancelarComo(p.id, "plazo");

    const r = await confirmar(p.numero, `mp-plazo-${p.id}`);
    expect(r.error, r.error?.message).toBeNull();
    expect(r.data).toEqual({ ok: true });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await compensacionesDe(p.id)).toHaveLength(0);
  }, 120_000);
});

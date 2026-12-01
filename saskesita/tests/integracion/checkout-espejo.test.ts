/**
 * 3h · El checkout calcula lo mismo que cobra `crear_pedido` (LFPC 7 Bis).
 *
 * Cada caso corre en `revertido(...)`: las tarifas de prueba y los pedidos se
 * deshacen y ninguna otra suite los ve. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { crearPedidoSql, revertido } from "../helpers/pedido-y-pago";
import { crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
import { calcularEnvio } from "@/lib/envio/tarifa";

const HAY_DB = credencialesPresentes();
const TARIFAS = { estafeta: 200, fedex: 250, correos: 100 };
const DESDE_4 = { estafeta: 260, fedex: 320, correos: 150 };
const UMBRAL = 5000;

/** Fija tarifas y umbral dentro de la transacción `c`. */
async function fijarTarifas(
  c: import("pg").Client,
  desde4: Record<string, number>,
): Promise<void> {
  await c.query("update public.configuracion set valor = $1::jsonb where clave = 'tarifas_envio'", [
    JSON.stringify(TARIFAS),
  ]);
  await c.query(
    "update public.configuracion set valor = $1::jsonb where clave = 'tarifas_envio_desde_4'",
    [JSON.stringify(desde4)],
  );
  await c.query(
    "update public.configuracion set valor = jsonb_build_object('monto', $1::numeric) where clave = 'umbral_envio_gratis'",
    [UMBRAL],
  );
}

describe.skipIf(!HAY_DB)("3h · checkout espejo · tarifa por piezas", () => {
  let contado = "";

  beforeAll(async () => {
    contado = (await crearVariante({ precio: 100, stock: 50 })).varianteId;
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("sin tarifa desde 4 capturada, 5 piezas: el TS y la BD cobran la de 1 a 3", async () => {
    const r = await revertido(async (c) => {
      await fijarTarifas(c, {});
      return crearPedidoSql(c, payloadPedido([{ variante_id: contado, cantidad: 5 }], { paqueteria: "fedex" }));
    });
    const ts = calcularEnvio({
      tarifas: TARIFAS, tarifasDesde4: {}, umbral: UMBRAL,
      paqueteria: "fedex", piezas: 5, subtotal: 500, metodo: "transferencia_manual",
    });
    expect(Number(r.envio)).toBe(ts);
    expect(ts).toBe(250);
  });

  it("con tarifa desde 4, 4 piezas: el TS y la BD cobran la desde 4", async () => {
    const r = await revertido(async (c) => {
      await fijarTarifas(c, DESDE_4);
      return crearPedidoSql(c, payloadPedido([{ variante_id: contado, cantidad: 4 }], { paqueteria: "estafeta" }));
    });
    const ts = calcularEnvio({
      tarifas: TARIFAS, tarifasDesde4: DESDE_4, umbral: UMBRAL,
      paqueteria: "estafeta", piezas: 4, subtotal: 400, metodo: "transferencia_manual",
    });
    expect(Number(r.envio)).toBe(ts);
    expect(ts).toBe(260);
  });
});

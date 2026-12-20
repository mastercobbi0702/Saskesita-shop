/**
 * B7 T8 · decisión M8 (Faltantes 14): el tope de 6 pedidos abiertos cuenta las preventas apartadas,
 * como dice la cláusula 3.7 de los Términos: «hasta 6 pedidos abiertos (esperando pago, con
 * comprobante en revisión o con preventa apartada). Si llegas al límite y quieres hacer otro pedido,
 * escríbenos y lo resolvemos contigo.». Con 6 preventas apartadas (anticipo verificado), el 7.º
 * pedido se rechaza, sea de existencia o de preventa, y el mensaje que ve la clienta es el de la 3.7.
 * Cuando una deja de estar abierta, vuelve a haber lugar. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mensajeDeError } from "@/lib/errores/codigos";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "../helpers/pedido-y-pago";
import { datos } from "../helpers/preventas";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";
import { apartar, crearPreventaProducto, verificar } from "../helpers/fila";

/** Las dos primeras oraciones de la cláusula 3.7, copiadas sin quitarles nada (R12; revisión de T8). */
const TOPE_ABIERTOS_3_7 =
  "Por seguridad, cada correo o teléfono puede tener a la vez hasta 3 pedidos esperando pago y hasta 6 pedidos abiertos (esperando pago, con comprobante en revisión o con preventa apartada). Si llegas al límite y quieres hacer otro pedido, escríbenos y lo resolvemos contigo.";

describe("M8 · el mensaje del tope de pedidos abiertos es el de la cláusula 3.7", () => {
  it("dice el tope, que cuenta las preventas apartadas, y qué hacer (escribirnos)", () => {
    expect(mensajeDeError("DEMASIADOS_PEDIDOS_ABIERTOS")).toBe(TOPE_ABIERTOS_3_7);
  });
});

describe.skipIf(!credencialesPresentes())("M8 · 6 preventas apartadas y el 7.º pedido", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 90_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("con 6 preventas apartadas, el 7.º se rechaza (existencia o preventa) hasta que una deja de estar abierta", async () => {
    const correo = `${MARCA}-coleccionista@saskesita.test`;
    const preventas = [await crearPreventaProducto({ precio: 900 }), await crearPreventaProducto({ precio: 1200 })];
    const apartadas: PedidoCreado[] = [];
    for (let i = 0; i < 6; i++) {
      const p = await apartar(preventas[i % 2].varianteId, 1, { email: correo });
      await verificar(jefa, p);
      apartadas.push(p);
    }
    const estados = await consultaPg<{ estado: string }>(
      "select estado::text as estado from public.pedidos where lower(email) = $1",
      [correo],
    );
    expect(estados.map((e) => e.estado)).toEqual(Array(6).fill("preventa_anticipo"));

    const existencia = await crearVariante({ precio: 300, stock: 5 });
    await expect(pedir([{ variante_id: existencia.varianteId, cantidad: 1 }], { email: correo })).rejects.toThrow(
      /^DEMASIADOS_PEDIDOS_ABIERTOS$/,
    );
    await expect(apartar(preventas[0].varianteId, 1, { email: correo })).rejects.toThrow(/^DEMASIADOS_PEDIDOS_ABIERTOS$/);
    // Ni el sin pagar ni la reserva quedaron: el rechazo no apartó nada.
    expect(
      (await consultaPg("select 1 from public.pedidos where lower(email) = $1", [correo])).length,
    ).toBe(6);

    // Una preventa deja de estar abierta (aquí la cancela la tienda): ya hay lugar para el 7.º.
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: apartadas[0].id, p_motivo: "error_inventario" }));
    const septimo = await pedir([{ variante_id: existencia.varianteId, cantidad: 1 }], { email: correo });
    expect(septimo.numero).toMatch(/^SK-/);
  }, 120_000);
});

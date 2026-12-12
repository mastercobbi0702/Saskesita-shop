/**
 * 3b · Tarifa de envío por piezas (decisión 8; spec pedido confiable A.5).
 *
 * Recorre tests/fixtures/casos-tarifa-envio.json, los mismos casos que usará la
 * función TS espejo del checkout (3h): lo que se cobra es lo que se muestra
 * (LFPC 7 Bis). Cada caso corre en una transacción que se revierte, así que las
 * tarifas de prueba no las ve ninguna otra suite.
 *
 * Se SALTA sin Supabase local.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { crearPedidoSql, revertido } from "../helpers/pedido-y-pago";
import { crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";

interface Caso {
  nombre: string;
  paqueteria: string;
  metodo: string;
  contado: number;
  preventa: number;
  piezas: number;
  subtotal: number;
  esperado: number;
}
interface Casos {
  precio_unitario: number;
  tarifas: Record<string, number>;
  tarifasDesde4: Record<string, number>;
  umbral: number;
  casos: Caso[];
}

const CASOS = JSON.parse(
  readFileSync(resolve(process.cwd(), "tests/fixtures/casos-tarifa-envio.json"), "utf8"),
) as Casos;
const HAY_DB = credencialesPresentes();

describe("3b · fixture de la tarifa por piezas", () => {
  it("cada caso es coherente: piezas = contado + preventa y subtotal = precio × piezas", () => {
    for (const c of CASOS.casos) {
      expect(c.piezas, c.nombre).toBe(c.contado + c.preventa);
      expect(c.subtotal, c.nombre).toBe(CASOS.precio_unitario * c.piezas);
    }
  });
});

describe.skipIf(!HAY_DB)("3b · tarifa de envío por piezas en crear_pedido", () => {
  let contado = "";
  let preventa = "";

  beforeAll(async () => {
    contado = (await crearVariante({ precio: CASOS.precio_unitario, stock: 50 })).varianteId;
    preventa = (
      await crearVariante({ precio: CASOS.precio_unitario, stock: 0, esPreventa: true })
    ).varianteId;
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it.each(CASOS.casos)("$nombre", async (caso) => {
    const items = [
      ...(caso.contado ? [{ variante_id: contado, cantidad: caso.contado }] : []),
      ...(caso.preventa ? [{ variante_id: preventa, cantidad: caso.preventa }] : []),
    ];
    const r = await revertido(async (c) => {
      await c.query("update public.configuracion set valor = $1::jsonb where clave = 'tarifas_envio'", [
        JSON.stringify(CASOS.tarifas),
      ]);
      await c.query(
        "update public.configuracion set valor = $1::jsonb where clave = 'tarifas_envio_desde_4'",
        [JSON.stringify(CASOS.tarifasDesde4)],
      );
      await c.query(
        "update public.configuracion set valor = jsonb_build_object('monto', $1::numeric) where clave = 'umbral_envio_gratis'",
        [CASOS.umbral],
      );
      return crearPedidoSql(
        c,
        payloadPedido(items, { metodo: caso.metodo, paqueteria: caso.paqueteria, cp: "39300" }),
      );
    });
    expect(Number(r.subtotal)).toBe(caso.subtotal);
    expect(r.envio_piezas).toBe(caso.piezas);
    expect(Number(r.envio)).toBe(caso.esperado);
    expect(Number(r.total)).toBe(caso.subtotal + caso.esperado);
  });
});

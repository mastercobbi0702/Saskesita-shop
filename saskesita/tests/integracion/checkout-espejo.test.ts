/**
 * 3h · El checkout calcula lo mismo que cobra `crear_pedido` (LFPC 7 Bis).
 *
 * B2 T6 (A/H1): cada escenario arma el payload como el checkout
 * (`armarPedido` → `paraCrearPedido`), con el precio de cada renglón y las
 * cifras que vio la clienta (`esperado`). crear_pedido las compara al centavo:
 * nunca debe salir PRECIO_CAMBIO y el total y lo que se paga hoy coinciden. Con
 * un centavo alterado, PRECIO_CAMBIO.
 *
 * Cada caso corre en `revertido(...)`: las tarifas de prueba y los pedidos se
 * deshacen y ninguna otra suite los ve. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearUsuario } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { crearPedidoSql, revertido } from "../helpers/pedido-y-pago";
import { crearVariante, limpiarTodo, payloadPedido } from "../helpers/siembra";
import { calcularEnvio } from "@/lib/envio/tarifa";
import { calcularResumen, type EntradaResumen, type Resumen } from "@/lib/checkout/resumen";
import { armarPedido, paraCrearPedido } from "@/lib/checkout/payload";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";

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

type Fila = Record<string, unknown>;

/**
 * Calcula el resumen como el checkout y manda a crear_pedido (dentro de `c`) el
 * payload que armaría: renglones con precio, anticipo y mínimo, y `esperado`.
 * `alterar` cambia el payload antes de mandarlo (el centavo de más).
 */
async function espejo(
  c: Client,
  articulos: ArticuloCarrito[],
  e: Partial<Omit<EntradaResumen, "articulos">> & { paqueteria: EntradaResumen["paqueteria"] },
  o: { extra?: Fila; authUid?: string | null; alterar?: (p: Fila & ReturnType<typeof paraCrearPedido>) => Fila } = {},
): Promise<{ ts: Resumen; r: Fila }> {
  const ts = calcularResumen({
    articulos,
    anticipos: {},
    tarifas: TARIFAS,
    tarifasDesde4: DESDE_4,
    umbral: UMBRAL,
    metodo: "transferencia_manual",
    descuentoCupon: 0,
    saldoDisponible: 0,
    usarSaldo: false,
    ...e,
  });
  const payload = {
    ...payloadPedido([], { paqueteria: e.paqueteria, usarSaldo: e.usarSaldo }),
    ...o.extra,
    ...paraCrearPedido(armarPedido(ts, articulos)),
  };
  const r = await crearPedidoSql(c, o.alterar ? o.alterar(payload) : payload, o.authUid ?? null);
  return { ts, r };
}

/** Lo que el checkout mostró es lo que crear_pedido cobró. */
function cuadra(ts: Resumen, r: Fila) {
  expect(Number(r.envio)).toBe(ts.envio);
  expect(Number(r.total)).toBe(ts.total);
  expect(Number(r.saldo_posterior)).toBe(ts.saldoPosterior);
  expect(Number(r.saldo_aplicado)).toBe(ts.saldoAplicado);
  expect(Number(r.a_pagar_hoy)).toBe(ts.aPagar);
}

function renglon(varianteId: string, precio: number, cantidad: number, preventa?: { anticipoPct: number }): ArticuloCarrito {
  return {
    varianteId, slug: "x", nombre: "X", categoria: "X", varianteDesc: null, precio, cantidad,
    esPreventa: !!preventa, anticipoPct: preventa?.anticipoPct ?? null, stockMax: preventa ? 99 : 20,
  };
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
    const { ts, r } = await revertido(async (c) => {
      await fijarTarifas(c, {});
      return espejo(c, [renglon(contado, 100, 5)], { paqueteria: "fedex", tarifasDesde4: {} });
    });
    const envio = calcularEnvio({
      tarifas: TARIFAS, tarifasDesde4: {}, umbral: UMBRAL,
      paqueteria: "fedex", piezas: 5, subtotal: 500, metodo: "transferencia_manual",
    });
    expect(ts.envio).toBe(envio);
    expect(envio).toBe(250);
    cuadra(ts, r);
  });

  it("con tarifa desde 4, 4 piezas: el TS y la BD cobran la desde 4", async () => {
    const { ts, r } = await revertido(async (c) => {
      await fijarTarifas(c, DESDE_4);
      return espejo(c, [renglon(contado, 100, 4)], { paqueteria: "estafeta" });
    });
    const envio = calcularEnvio({
      tarifas: TARIFAS, tarifasDesde4: DESDE_4, umbral: UMBRAL,
      paqueteria: "estafeta", piezas: 4, subtotal: 400, metodo: "transferencia_manual",
    });
    expect(ts.envio).toBe(envio);
    expect(envio).toBe(260);
    cuadra(ts, r);
  });

  it("con la tarifa desde 4 que el checkout no conocía, sale PRECIO_CAMBIO (no cobra otro envío)", async () => {
    await revertido(async (c) => {
      await fijarTarifas(c, DESDE_4);
      // El checkout cree que no hay tarifa desde 4: muestra 200, la BD cobraría 260.
      await expect(
        espejo(c, [renglon(contado, 100, 4)], { paqueteria: "estafeta", tarifasDesde4: {} }),
      ).rejects.toThrow(/PRECIO_CAMBIO/);
    });
  });
});

describe.skipIf(!HAY_DB)("3h · checkout espejo · total, anticipo y hoy", () => {
  let contado = "";
  let preventa = "";

  beforeAll(async () => {
    contado = (await crearVariante({ precio: 150.5, stock: 20 })).varianteId;
    preventa = (await crearVariante({ precio: 999.99, stock: 0, esPreventa: true, anticipoPct: 50 })).varianteId;
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("mixto con anticipo elegido: total, envío, saldo y a_pagar_hoy iguales", async () => {
    const articulos = [renglon(contado, 150.5, 2), renglon(preventa, 999.99, 2, { anticipoPct: 50 })];
    const { ts, r } = await revertido(async (c) => {
      await fijarTarifas(c, DESDE_4);
      return espejo(c, articulos, { paqueteria: "fedex", anticipos: { [preventa]: 1200.1 } });
    });
    expect(ts.piezas).toBe(4);
    cuadra(ts, r);
  });

  it("preventa con el mínimo (anticipo null): la BD calcula el mismo mínimo", async () => {
    const { ts, r } = await revertido(async (c) => {
      await fijarTarifas(c, DESDE_4);
      return espejo(c, [renglon(preventa, 999.99, 1, { anticipoPct: 50 })], { paqueteria: "estafeta" });
    });
    expect(ts.preventa[0].minimo).toBe(500);
    cuadra(ts, r);
  });

  it("contado con cupón de porcentaje y saldo a favor: descuento, total, hoy y a pagar iguales", async () => {
    const clienta = await crearUsuario();
    const { ts, r } = await revertido(async (c) => {
      await fijarTarifas(c, DESDE_4);
      const codigo = `${MARCA}-espejo-15`;
      await c.query(
        `insert into public.cupones(codigo, tipo, valor, activo, minimo_compra, usos_actuales)
         values ($1, 'porcentaje', 15, true, 0, 0)`,
        [codigo],
      );
      await c.query(
        "insert into public.saldos_a_favor(cliente_id, monto, origen, estado) values ($1, 100.25, 'otro', 'disponible')",
        [clienta.clienteId],
      );
      // El descuento que ve el checkout sale de previsualizar_cupon, como en la tienda web.
      const articulos = [renglon(contado, 150.5, 3)];
      const { rows } = await c.query<{ d: { descuento: number } }>(
        "select public.previsualizar_cupon($1, $2, false) as d",
        [codigo, 451.5],
      );
      return espejo(
        c,
        articulos,
        { paqueteria: "estafeta", descuentoCupon: Number(rows[0].d.descuento), saldoDisponible: 100.25, usarSaldo: true },
        { extra: { email: clienta.email, cupon: codigo }, authUid: clienta.userId },
      );
    });
    // 451.50 − 15 % (67.73) + 200 = 583.77; menos 100.25 de saldo = 483.52.
    expect(ts).toMatchObject({ descuento: 67.73, total: 583.77, saldoAplicado: 100.25, aPagar: 483.52 });
    expect(Number(r.descuento)).toBe(ts.descuento);
    cuadra(ts, r);
  });

  it("con un centavo alterado en el precio, el anticipo mínimo o una cifra: PRECIO_CAMBIO", async () => {
    const articulos = [renglon(contado, 150.5, 2), renglon(preventa, 999.99, 2, { anticipoPct: 50 })];
    type P = Fila & ReturnType<typeof paraCrearPedido>;
    const alteraciones: [string, (p: P) => Fila][] = [
      ["precio", (p) => ({ ...p, items: p.items.map((i, n) => (n === 0 ? { ...i, precio: Number(i.precio) + 0.01 } : i)) })],
      ["anticipo mínimo", (p) => ({ ...p, items: p.items.map((i) => (i.anticipo_minimo != null ? { ...i, anticipo_minimo: Number(i.anticipo_minimo) - 0.01 } : i)) })],
      ["a pagar", (p) => ({ ...p, esperado: { ...p.esperado!, a_pagar: p.esperado!.a_pagar + 0.01 } })],
    ];
    for (const [que, alterar] of alteraciones) {
      await revertido(async (c) => {
        await fijarTarifas(c, DESDE_4);
        await expect(espejo(c, articulos, { paqueteria: "fedex" }, { alterar }), que).rejects.toThrow(/PRECIO_CAMBIO/);
      });
    }
  });
});

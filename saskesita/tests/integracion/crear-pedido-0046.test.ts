/**
 * B2 T6 · A/H1 (T&C 3.2; checkout §4.2 y §4.4; inv:compra/F1/10) · «El precio
 * que aceptas es el que pagas».
 *
 * crear_pedido (0046) compara al centavo, sin tolerancia (D8), lo que vio la
 * clienta con lo que hay en la BD:
 *   - `items[].precio` con el precio vigente → `PRECIO_CAMBIO`, campo «precio»;
 *   - `items[].anticipo_minimo` con el mínimo de la preventa → campo «anticipo»,
 *     antes de validar el anticipo (no sale ANTICIPO_FUERA_DE_RANGO);
 *   - `esperado.{total, hoy, a_pagar}` con las cifras calculadas → `PRECIO_CAMBIO`
 *     con las cifras reales en el detalle (envío, saldo que ya se gastó…).
 * La excepción deshace el pedido, la reserva, el cupón y el saldo. Sin `precio`
 * ni `esperado` (pestaña vieja) se crea como antes. Con la tienda apagada
 * también se compara.
 *
 * Cada caso corre en `revertido` y llama a crear_pedido como la acción
 * (service role con `auth_uid`), dentro de un savepoint: después del error se
 * mira la BD en la misma transacción. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, crearUsuario } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { revertido } from "../helpers/pedido-y-pago";
import {
  asegurarConfig,
  crearVariante,
  limpiarTodo,
  payloadPedido,
  telefonoPrueba,
  type Variante,
} from "../helpers/siembra";
import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { armarPedido, paraCrearPedido } from "@/lib/checkout/payload";
import { calcularResumen } from "@/lib/checkout/resumen";

const HAY_DB = credencialesPresentes();
const TARIFAS = { estafeta: 200, fedex: 250, correos: 100 };

type Fila = Record<string, unknown>;
type Intento = { ok: true; r: Fila } | { ok: false; codigo: string; detalle: Fila | null };

async function tienda(c: Client, activo: boolean) {
  await c.query(
    "update public.configuracion set valor = jsonb_set(valor, '{activo}', to_jsonb($1::boolean)) where clave = 'pedido_confiable'",
    [activo],
  );
}
const encender = (c: Client) => tienda(c, true);
const apagar = (c: Client) => tienda(c, false);

/** crear_pedido como lo llama la acción (service role y `auth_uid`), en un savepoint de `c`. */
async function intentar(c: Client, payload: Fila, authUid: string | null = null): Promise<Intento> {
  await c.query("savepoint intento");
  try {
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ role: "service_role" })]);
    const { rows } = await c.query<{ r: Fila }>("select public.crear_pedido($1::jsonb) as r", [
      JSON.stringify({ ...payload, auth_uid: authUid }),
    ]);
    await c.query("release savepoint intento");
    return { ok: true, r: rows[0].r };
  } catch (e) {
    await c.query("rollback to savepoint intento");
    const err = e as { message: string; detail?: string };
    return { ok: false, codigo: err.message, detalle: err.detail ? (JSON.parse(err.detail) as Fila) : null };
  }
}

/** El renglón del carrito con lo que vio la clienta (por omisión, lo que hay en la BD). */
function articulo(v: Variante, o: Partial<ArticuloCarrito> = {}): ArticuloCarrito {
  return {
    varianteId: v.varianteId,
    slug: "x",
    nombre: "x",
    categoria: "x",
    varianteDesc: null,
    precio: v.precio,
    esPreventa: false,
    anticipoPct: null,
    cantidad: 1,
    stockMax: 10,
    ...o,
  };
}

/** El payload que armaría el checkout con ese carrito: renglones, cifras y casillas. */
function compra(
  articulos: ArticuloCarrito[],
  o: { email?: string; saldo?: number; anticipos?: Record<string, number>; descuento?: number } = {},
) {
  const resumen = calcularResumen({
    articulos,
    anticipos: o.anticipos ?? {},
    tarifas: TARIFAS,
    tarifasDesde4: {},
    umbral: 5000,
    paqueteria: "estafeta",
    metodo: "transferencia_manual",
    descuentoCupon: o.descuento ?? 0,
    saldoDisponible: o.saldo ?? 0,
    usarSaldo: (o.saldo ?? 0) > 0,
  });
  return {
    ...payloadPedido([], { email: o.email, usarSaldo: (o.saldo ?? 0) > 0 }),
    acepta_terminos: true,
    acepta_pena_preventa: true,
    ...paraCrearPedido(armarPedido(resumen, articulos)),
  } as Fila & { items: Fila[]; esperado: { total: number; hoy: number; a_pagar: number } };
}

/** Lo que una compra mueve: pedidos del correo, inventario, usos del cupón, saldos y consumos. */
async function foto(c: Client, o: { email: string; varianteIds: string[]; cuponId?: string; clienteId?: string | null }) {
  const q = async (t: string, p: unknown[]) => (await c.query(t, p)).rows;
  return {
    pedidos: await q("select count(*)::int as n from public.pedidos where email = $1", [o.email]),
    inventario: await q(
      "select variante_id, stock_actual, stock_reservado from public.inventario where variante_id = any($1::uuid[]) order by variante_id",
      [o.varianteIds],
    ),
    cupon: o.cuponId ? await q("select usos_actuales from public.cupones where id = $1", [o.cuponId]) : null,
    saldos: o.clienteId
      ? await q(
          "select id, monto::text, estado::text, expira_en::text from public.saldos_a_favor where cliente_id = $1 order by id",
          [o.clienteId],
        )
      : null,
    consumos: o.clienteId
      ? await q(
          `select count(*)::int as n from public.saldo_consumos sc
             join public.saldos_a_favor s on s.id = sc.saldo_id where s.cliente_id = $1`,
          [o.clienteId],
        )
      : null,
  };
}

async function darSaldo(c: Client, clienteId: string | null, monto: number) {
  await c.query(
    "insert into public.saldos_a_favor(cliente_id, monto, origen, estado) values ($1, $2, 'otro', 'disponible')",
    [clienteId, monto],
  );
}

describe.skipIf(!HAY_DB)("B2 T6 · crear_pedido compara lo que vio la clienta (A/H1)", () => {
  const NOMBRE_FIGURA = `${MARCA} Figura T6`;
  const NOMBRE_LLAVERO = `${MARCA} Llavero T6`;
  const NOMBRE_PREVENTA = `${MARCA} Preventa T6`;
  let figura: Variante;
  let llavero: Variante;
  let preventa: Variante;

  beforeAll(async () => {
    await asegurarConfig();
    figura = await crearVariante({ precio: 650, stock: 5, nombre: NOMBRE_FIGURA });
    llavero = await crearVariante({ precio: 300, stock: 5, nombre: NOMBRE_LLAVERO });
    preventa = await crearVariante({ precio: 1000, stock: 0, esPreventa: true, anticipoPct: 30, nombre: NOMBRE_PREVENTA });
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("1 · precio viejo (500 con 650 en la BD): PRECIO_CAMBIO con el producto; no se mueve nada", async () => {
    const clienta = await crearUsuario();
    await revertido(async (c) => {
      await encender(c);
      const {
        rows: [cupon],
      } = await c.query<{ id: string; codigo: string }>(
        `insert into public.cupones(codigo, tipo, valor, activo, minimo_compra, usos_actuales)
         values ($1, 'monto', 50, true, 0, 0) returning id, codigo`,
        [`${MARCA}-t6-1`],
      );
      await darSaldo(c, clienta.clienteId, 100);
      const cual = { email: clienta.email, varianteIds: [figura.varianteId], cuponId: cupon.id, clienteId: clienta.clienteId };
      const antes = await foto(c, cual);

      const vieja = { ...compra([articulo(figura, { precio: 500 })], { email: clienta.email, saldo: 100, descuento: 50 }), cupon: cupon.codigo };
      expect(await intentar(c, vieja, clienta.userId)).toEqual({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { productos: [{ producto: NOMBRE_FIGURA, variante_id: figura.varianteId, campo: "precio" }] },
      });
      expect(await foto(c, cual)).toEqual(antes);

      // Testigo: con el precio al día, la misma compra entra y sí mueve todo.
      const alDia = { ...compra([articulo(figura)], { email: clienta.email, saldo: 100, descuento: 50 }), cupon: cupon.codigo };
      const r = await intentar(c, alDia, clienta.userId);
      expect(r).toMatchObject({ ok: true, r: { total: 800, a_pagar_hoy: 700, saldo_aplicado: 100, descuento: 50 } });
      expect(await foto(c, cual)).not.toEqual(antes);
    });
  });

  it("1b · con dos precios viejos, los dos van en el detalle", async () => {
    await revertido(async (c) => {
      await encender(c);
      const p = compra([articulo(figura, { precio: 500 }), articulo(llavero, { precio: 299.99 })]);
      const r = await intentar(c, p);
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.codigo).toBe("PRECIO_CAMBIO");
      expect(r.detalle?.productos).toHaveLength(2);
      expect(r.detalle?.productos).toEqual(
        expect.arrayContaining([
          { producto: NOMBRE_FIGURA, variante_id: figura.varianteId, campo: "precio" },
          { producto: NOMBRE_LLAVERO, variante_id: llavero.varianteId, campo: "precio" },
        ]),
      );
    });
  });

  it("2 · preventa con el anticipo subido del 30 al 50 %: PRECIO_CAMBIO del anticipo, no ANTICIPO_FUERA_DE_RANGO", async () => {
    await revertido(async (c) => {
      await encender(c);
      // Vio un mínimo de 300 y eligió 400; ahora el mínimo es 500.
      const art = articulo(preventa, { esPreventa: true, anticipoPct: 30, stockMax: 99 });
      const p = compra([art], { anticipos: { [preventa.varianteId]: 400 } });
      expect(p.items[0]).toMatchObject({ precio: 1000, anticipo: 400, anticipo_minimo: 300 });
      await c.query("update public.productos set anticipo_pct = 50 where id = $1", [preventa.productoId]);

      expect(await intentar(c, p)).toEqual({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { productos: [{ producto: NOMBRE_PREVENTA, variante_id: preventa.varianteId, campo: "anticipo" }] },
      });
      // Sin el mínimo que vio (pestaña vieja), el mismo anticipo choca como antes.
      const sinMinimo = { ...p, items: p.items.map(({ anticipo_minimo: _m, ...i }) => i) };
      expect(await intentar(c, sinMinimo)).toMatchObject({ ok: false, codigo: "ANTICIPO_FUERA_DE_RANGO" });
    });
  });

  it("3 · cambió la tarifa de envío: PRECIO_CAMBIO con el total, hoy, a pagar y envío reales", async () => {
    await revertido(async (c) => {
      await encender(c);
      const p = compra([articulo(figura)]);
      expect(p.esperado).toEqual({ total: 850, hoy: 850, a_pagar: 850 });
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{estafeta}', '250') where clave = 'tarifas_envio'",
      );
      const antes = await foto(c, { email: String(p.email), varianteIds: [figura.varianteId] });
      expect(await intentar(c, p)).toEqual({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { productos: [], total: 900, hoy: 900, a_pagar: 900, envio: 250 },
      });
      expect(await foto(c, { email: String(p.email), varianteIds: [figura.varianteId] })).toEqual(antes);
    });
  });

  it("4 · otro pedido ya gastó el saldo: PRECIO_CAMBIO por lo que se paga hoy; los saldos no cambian", async () => {
    const clienta = await crearUsuario();
    await revertido(async (c) => {
      await encender(c);
      await darSaldo(c, clienta.clienteId, 100);
      // Vio 850 − 100 de saldo = 750 por pagar hoy.
      const p = compra([articulo(figura)], { email: clienta.email, saldo: 100 });
      expect(p.esperado).toEqual({ total: 850, hoy: 850, a_pagar: 750 });

      // En otra pestaña, otro pedido gasta los 100 primero.
      const otro = await intentar(c, compra([articulo(llavero)], { email: clienta.email, saldo: 100 }), clienta.userId);
      expect(otro).toMatchObject({ ok: true, r: { saldo_aplicado: 100 } });

      const cual = { email: clienta.email, varianteIds: [figura.varianteId], clienteId: clienta.clienteId };
      const antes = await foto(c, cual);
      expect(await intentar(c, p, clienta.userId)).toEqual({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { productos: [], total: 850, hoy: 850, a_pagar: 850, envio: 200 },
      });
      expect(await foto(c, cual)).toEqual(antes);
    });
  });

  it("5 · al centavo: iguales se crea; 0.01 de diferencia en el precio o en una cifra → PRECIO_CAMBIO (D8)", async () => {
    await revertido(async (c) => {
      await encender(c);
      const p = compra([articulo(figura)]);
      expect(await intentar(c, p)).toMatchObject({ ok: true, r: { total: 850, a_pagar_hoy: 850 } });

      expect(await intentar(c, compra([articulo(figura, { precio: 650.01 })]))).toMatchObject({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { productos: [{ variante_id: figura.varianteId, campo: "precio" }] },
      });
      const reales = { productos: [], total: 850, hoy: 850, a_pagar: 850, envio: 200 };
      for (const cifra of ["total", "hoy", "a_pagar"] as const) {
        const q = compra([articulo(figura)]);
        const r = await intentar(c, { ...q, esperado: { ...q.esperado, [cifra]: 849.99 } });
        expect(r, cifra).toEqual({ ok: false, codigo: "PRECIO_CAMBIO", detalle: reales });
      }
    });
  });

  it("6 · sin precio ni esperado (pestaña vieja) se crea como antes", async () => {
    await revertido(async (c) => {
      await encender(c);
      const p = { ...payloadPedido([{ variante_id: figura.varianteId, cantidad: 1 }]), acepta_terminos: true };
      expect(await intentar(c, p)).toMatchObject({ ok: true, r: { total: 850, a_pagar_hoy: 850 } });
    });
  });

  it("7 · con la tienda apagada también se compara", async () => {
    await revertido(async (c) => {
      await apagar(c);
      expect(await intentar(c, compra([articulo(figura, { precio: 500 })]))).toMatchObject({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { productos: [{ campo: "precio" }] },
      });
      const q = compra([articulo(figura)]);
      expect(await intentar(c, { ...q, esperado: { ...q.esperado, total: 800 } })).toMatchObject({
        ok: false,
        codigo: "PRECIO_CAMBIO",
        detalle: { total: 850 },
      });
      expect(await intentar(c, compra([articulo(figura)]))).toMatchObject({ ok: true });
    });
  });

  it("por la API (service role) el detalle llega en error.details, que lee la acción; no queda pedido", async () => {
    const p = compra([articulo(figura, { precio: 500 })]);
    const { data, error } = await admin().rpc("crear_pedido", { payload: p });
    expect(data).toBeNull();
    expect(error).toMatchObject({ code: "P0001", message: "PRECIO_CAMBIO" });
    expect(JSON.parse(String(error?.details))).toEqual({
      productos: [{ producto: NOMBRE_FIGURA, variante_id: figura.varianteId, campo: "precio" }],
    });
    const { count } = await admin().from("pedidos").select("id", { count: "exact", head: true }).eq("email", String(p.email));
    expect(count).toBe(0);
  });

  it("regresión de B1 T12: con cuenta, el pedido sigue guardando su domicilio en direcciones", async () => {
    const clienta = await crearUsuario();
    await revertido(async (c) => {
      await encender(c);
      const r = await intentar(c, compra([articulo(figura)], { email: clienta.email }), clienta.userId);
      expect(r).toMatchObject({ ok: true });
      const { rows } = await c.query(
        "select nombre_destinatario, calle, ciudad, estado, cp, es_principal from public.direcciones where cliente_id = $1",
        [clienta.clienteId],
      );
      expect(rows).toEqual([
        {
          nombre_destinatario: "QA Comprador",
          calle: "Calle de Prueba 1",
          ciudad: "Acapulco",
          estado: "Guerrero",
          cp: "39300",
          es_principal: true,
        },
      ]);
    });
  });
});

describe.skipIf(!HAY_DB)("B2 T8 · contra entrega pide WhatsApp con la tienda encendida (A/H5)", () => {
  let figura: Variante;

  beforeAll(async () => {
    await asegurarConfig();
    figura = await crearVariante({ precio: 650, stock: 5, nombre: `${MARCA} Figura T8` });
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  /** Contra entrega en Acapulco (CP 39300), con el teléfono que se pida; sin `esperado` ni casillas de más. */
  const contraEntrega = (telefono: string | null, metodo = "contra_entrega"): Fila => ({
    ...payloadPedido([{ variante_id: figura.varianteId, cantidad: 1 }], { metodo }),
    telefono,
    acepta_terminos: true,
  });

  it("1 · encendida, contra entrega sin teléfono, con «744» o con uno que no existe en México: TELEFONO_REQUERIDO y no queda pedido", async () => {
    await revertido(async (c) => {
      await encender(c);
      // Fix ronda 1: en México ningún número de 10 dígitos empieza con 0 o 1
      // («52 1 744 123 456» no debe quedar como «1744123456»).
      for (const tel of [null, "", "744", "744 123 456", "044 123 4567", "52 1 744 123 456"]) {
        const p = contraEntrega(tel);
        expect(await intentar(c, p), String(tel)).toMatchObject({ ok: false, codigo: "TELEFONO_REQUERIDO" });
        const { rows } = await c.query("select count(*)::int as n from public.pedidos where email = $1", [p.email]);
        expect(rows[0].n).toBe(0);
      }
    });
  });

  it("2 · encendida, contra entrega con «+52 744 123 4567» (o 521, o 10 dígitos): se crea", async () => {
    await revertido(async (c) => {
      await encender(c);
      // Números únicos (el tope por teléfono no choca con otras corridas), en los tres formatos.
      const t = () => telefonoPrueba().replace(/^(\d{3})(\d{3})(\d{4})$/, "$1 $2 $3");
      for (const tel of [`+52 ${t()}`, `521 ${t()}`, telefonoPrueba()]) {
        expect(await intentar(c, contraEntrega(tel)), tel).toMatchObject({ ok: true, r: { metodo_pago: "contra_entrega" } });
      }
    });
  });

  it("3 · apagada, contra entrega sin teléfono: se crea (compatibilidad)", async () => {
    await revertido(async (c) => {
      await apagar(c);
      expect(await intentar(c, contraEntrega(null))).toMatchObject({ ok: true, r: { metodo_pago: "contra_entrega" } });
    });
  });

  it("4 · encendida, transferencia sin teléfono: se crea", async () => {
    await revertido(async (c) => {
      await encender(c);
      expect(await intentar(c, contraEntrega(null, "transferencia_manual"))).toMatchObject({
        ok: true,
        r: { metodo_pago: "transferencia_manual" },
      });
    });
  });
});

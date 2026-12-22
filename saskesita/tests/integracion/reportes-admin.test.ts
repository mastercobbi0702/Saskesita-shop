/**
 * B7 T6 (Panel 14; M7) · las consultas de Reportes contra la API LOCAL, con la
 * sesión de una administradora (las políticas de lectura del personal, 0045):
 *  - el embed `pedidos!inner(estado)` con su filtro funciona en PostgREST y el
 *    top deja fuera el pedido cancelado y el renglón cancelado;
 *  - con más de 1000 renglones (el `max_rows` de PostgREST) el top los suma
 *    todos;
 *  - B7-bis T1 (5): «Total vendido» = productos + envío − reclamaciones, al centavo, y cuenta lo
 *    sembrado; «Devuelto» va aparte (revisión de T1);
 *  - B7-ter T3 ([2]): con compensaciones sembradas (una revocación por transferir y una reclamación
 *    transferida, más dos que no cuentan), «Devuelto» y «Reclamaciones» suben justo lo sembrado, y lo
 *    que pinta Reportes es lo que suman todas las filas de la base leídas en el mismo intento.
 * Lo sembrado lleva la MARCA (lo borra `limpiarTodo`). La base la comparten
 * otras suites, así que el top se prueba con un producto de muchas piezas y las
 * ventas con cotas, no con totales exactos. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type {
  CompensacionVentaRow,
  PedidoVentaRow,
  RenglonVentaRow,
  ReporteVentas,
} from "@/lib/datos/reportes-admin";
import { conectar } from "../helpers/avisos-sql";
import { crearAdmin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

const sesion = vi.hoisted(() => ({ sb: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sesion.sb }));

const { agregarVentas, reporteProductos, reporteVentas } = await import("@/lib/datos/reportes-admin");

const HAY_DB = credencialesPresentes();
const NOMBRE = `${MARCA} Top de Reportes`;
const RENGLONES = 1050;

let n = 0;
/** Un pedido sembrado por SQL (sin triggers) con sus renglones del producto de la prueba. */
async function pedidoCon(
  c: Client,
  o: { estado: string; total: number; envio: number; renglones: number; cantidad: number; renglonCancelado?: boolean },
): Promise<void> {
  const k = n++;
  await c.query("begin");
  try {
    await c.query("set local session_replication_role = replica");
    const { rows } = await c.query<{ id: string }>(
      `insert into public.pedidos (numero, email, es_invitado, estado, subtotal, envio_costo, total, metodo_pago,
                                   paqueteria, direccion_envio)
       values ($1, $2, true, $3::public.estado_pedido, $4::numeric - $5::numeric, $5, $4, 'transferencia_manual', 'estafeta', '{}'::jsonb)
       returning id`,
      [`SK-${MARCA}-rep-${k}`, `${MARCA}-rep${k}@saskesita.test`, o.estado, o.total, o.envio],
    );
    await c.query(
      `insert into public.pedido_items (pedido_id, producto_nombre, precio_unitario, cantidad, cancelado_en,
                                        cancelacion_causa)
       select $1, $2, 10, $3, case when $5 then now() end, case when $5 then 'proveedor' end
         from generate_series(1, $4::int)`,
      [rows[0].id, NOMBRE, o.cantidad, o.renglones, o.renglonCancelado ?? false],
    );
    await c.query("commit");
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
}

/**
 * B7-ter T3 ([2]): un pedido entregado con lo que devuelve dinero. Cuentan la revocación por transferir
 * de la pieza que volvió ($123.45, «Devuelto») y la reclamación por defecto ya transferida de la que se
 * quedó ($67.89, «Devuelto» y «Reclamaciones»). No cuentan una revocación cancelada ni una bonificación.
 */
const COMPENSACIONES = [
  { causa: "revocacion", estado: "por_transferir", monto: 123.45 },
  { causa: "defecto", estado: "transferido", monto: 67.89 },
  { causa: "revocacion", estado: "cancelada", monto: 999 },
  { causa: "bonificacion", estado: "transferido", monto: 50 },
];
/** Lo que ese pedido suma a «Ventas e ingresos», en centavos. */
const SUBE = { productos: 40_000, envio: 9_900, reclamaciones: 6_789, devuelto: 19_134, total: 43_111, pedidos: 1 };

async function pedidoConCompensaciones(c: Client): Promise<string> {
  await c.query("begin");
  try {
    await c.query("set local session_replication_role = replica");
    const { rows } = await c.query<{ id: string }>(
      `insert into public.pedidos (numero, email, es_invitado, estado, subtotal, envio_costo, total, metodo_pago,
                                   paqueteria, direccion_envio)
       values ($1, $2, true, 'entregado', 500, 99, 599, 'transferencia_manual', 'estafeta', '{}'::jsonb)
       returning id`,
      [`SK-${MARCA}-rep-comp`, `${MARCA}-repcomp@saskesita.test`],
    );
    const id = rows[0].id;
    await c.query(
      `insert into public.pedido_items (pedido_id, producto_nombre, precio_unitario, cantidad, cancelado_en, cancelacion_causa)
       values ($1, $2, 400, 1, null, null), ($1, $2, 100, 1, now(), 'revocacion')`,
      [id, `${MARCA} Devuelto de Reportes`],
    );
    for (const k of COMPENSACIONES)
      await c.query(
        `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, monto_de_saldo, estado,
                                            bonificacion_supuesto)
         values ($1, $2::text, array['reembolso', 'credito'], $3, 0, $4,
                 case when $2::text = 'bonificacion' then 'defecto' end)`,
        [id, k.causa, k.monto, k.estado],
      );
    await c.query("commit");
    return id;
  } catch (e) {
    await c.query("rollback");
    throw e;
  }
}

/** TODAS las filas de la base (sin los filtros de reporteVentas): agregarVentas decide qué cuenta. */
async function filasDeLaBase(c: Client) {
  const pedidos = (
    await c.query<PedidoVentaRow>("select id, estado, subtotal, descuento, envio_costo from public.pedidos")
  ).rows;
  const renglones = (
    await c.query<RenglonVentaRow>(
      "select pedido_id, es_preventa, precio_unitario, cantidad, cancelado_en from public.pedido_items",
    )
  ).rows;
  const compensaciones = (
    await c.query<CompensacionVentaRow>(
      "select pedido_id, causa, estado, monto_de_pago, monto_de_saldo from public.compensaciones",
    )
  ).rows;
  return { pedidos, renglones, compensaciones };
}

const cifrasDe = (f: Awaited<ReturnType<typeof filasDeLaBase>>, fuera: string[] = []): ReporteVentas =>
  agregarVentas(
    f.pedidos.filter((p) => !fuera.includes(p.id)),
    f.renglones.filter((r) => !fuera.includes(r.pedido_id)),
    f.compensaciones.filter((k) => !fuera.includes(k.pedido_id)),
  );

describe.skipIf(!HAY_DB)("Reportes contra la API local (B7 T6)", () => {
  let c: Client;
  let conCompensaciones: string;

  beforeAll(async () => {
    c = await conectar();
    sesion.sb = (await crearAdmin("administradora")).sb;
    await pedidoCon(c, { estado: "pagado", total: 1234.56, envio: 200, renglones: RENGLONES, cantidad: 10 });
    await pedidoCon(c, { estado: "cancelado", total: 999.99, envio: 0, renglones: 1, cantidad: 50_000 });
    await pedidoCon(c, { estado: "pendiente_pago", total: 999.99, envio: 0, renglones: 1, cantidad: 50_000 });
    await pedidoCon(c, {
      estado: "entregado",
      total: 0.3,
      envio: 0.1,
      renglones: 1,
      cantidad: 50_000,
      renglonCancelado: true,
    });
    conCompensaciones = await pedidoConCompensaciones(c);
  }, 60_000);

  afterAll(async () => {
    await c?.end();
    await limpiarTodo();
  });

  it("el top suma los 1050 renglones vendidos y deja fuera el pedido cancelado, el sin pagar y el renglón cancelado", async () => {
    const r = (await reporteProductos())!;
    expect(r.topProductos.find((p) => p.nombre === NOMBRE)).toEqual({ nombre: NOMBRE, unidades: RENGLONES * 10 });
  });

  // B7-bis T1 (5; FX-07/3): total vendido = productos + envío − reclamaciones, con las consultas de
  // verdad (las compensaciones, con la sesión de la administradora); «Devuelto» va aparte y no se suma
  // (revisión de T1). Las cifras al centavo de cada caso están en ventas-por-mes.test.ts y en la unitaria.
  it("«Total vendido» = productos + envío − reclamaciones, al centavo; «Devuelto» aparte", async () => {
    const v = (await reporteVentas())!;
    expect(v).not.toBeNull();
    const c = (n: number) => Math.round(n * 100);
    expect(c(v.productos) + c(v.envio) - c(v.reclamaciones)).toBe(c(v.totalVendido));
    expect(v.devuelto).toBeGreaterThanOrEqual(0);
    expect(v.numPedidos).toBeGreaterThanOrEqual(2);
    // Los productos son los renglones vivos (1050 × 10 piezas de $10); el renglón cancelado no suma.
    expect(v.productos).toBeGreaterThanOrEqual(RENGLONES * 10 * 10);
    expect(v.envio).toBeGreaterThanOrEqual(200.1);
  });

  // B7-ter T3 ([2]): las consultas de compensaciones por PostgREST (`.in("causa")`, `.in("estado")`) con
  // datos. La base la comparten las demás suites: en un mismo intento se leen todas las filas, la
  // pantalla (reporteVentas) y otra vez las filas; si la base cambió en medio, se repite. Así no se
  // restan cifras globales leídas en momentos distintos.
  it("«Devuelto» y «Reclamaciones» suben justo lo sembrado y Reportes suma lo mismo que todas las filas de la base", async () => {
    const cent = (n: number) => Math.round(n * 100);
    await vi.waitFor(
      async () => {
        const antes = await filasDeLaBase(c);
        const v = await reporteVentas();
        const despues = await filasDeLaBase(c);
        const todas = cifrasDe(antes);
        expect(cifrasDe(despues), "la base cambió mientras se leía Reportes").toEqual(todas);
        expect(v).toEqual(todas);
        const sin = cifrasDe(antes, [conCompensaciones]);
        expect({
          productos: cent(todas.productos) - cent(sin.productos),
          envio: cent(todas.envio) - cent(sin.envio),
          reclamaciones: cent(todas.reclamaciones) - cent(sin.reclamaciones),
          devuelto: cent(todas.devuelto) - cent(sin.devuelto),
          total: cent(todas.totalVendido) - cent(sin.totalVendido),
          pedidos: todas.numPedidos - sin.numPedidos,
        }).toEqual(SUBE);
      },
      { timeout: 30_000, interval: 250 },
    );
  });
});

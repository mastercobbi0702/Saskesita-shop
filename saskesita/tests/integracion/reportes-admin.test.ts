/**
 * B7 T6 (Panel 14; M7) · las consultas de Reportes contra la API LOCAL, con la
 * sesión de una administradora (las políticas de lectura del personal, 0045):
 *  - el embed `pedidos!inner(estado)` con su filtro funciona en PostgREST y el
 *    top deja fuera el pedido cancelado y el renglón cancelado;
 *  - con más de 1000 renglones (el `max_rows` de PostgREST) el top los suma
 *    todos;
 *  - B7-bis T1 (5): «Total vendido» = productos + envío − reclamaciones, al centavo, y cuenta lo
 *    sembrado; «Devuelto» va aparte (revisión de T1).
 * Lo sembrado lleva la MARCA (lo borra `limpiarTodo`). La base la comparten
 * otras suites, así que el top se prueba con un producto de muchas piezas y las
 * ventas con cotas, no con totales exactos. Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { conectar } from "../helpers/avisos-sql";
import { crearAdmin } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

const sesion = vi.hoisted(() => ({ sb: null as unknown }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => sesion.sb }));

const { reporteProductos, reporteVentas } = await import("@/lib/datos/reportes-admin");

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

describe.skipIf(!HAY_DB)("Reportes contra la API local (B7 T6)", () => {
  let c: Client;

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
});

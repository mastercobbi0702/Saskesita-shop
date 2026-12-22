/**
 * Helpers de las pruebas de 3b · pedido y pago en la BD (fase 3).
 *
 * Los helpers de §12 del spec (conComprobante, vencerPago, avisosDe…) viven en
 * `pedido-confiable.ts` (3a). Aquí van los que usan las pruebas de 3b y las
 * viejas que 3b ajusta: crear pedidos y leer su estado, SQL directo, cambiar la
 * configuración SIN que la vean las suites que corren en paralelo (transacción
 * que se revierte), crear compras con Mercado Pago y envejecer un pedido.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { admin } from "./clientes";
import { crearPedidoComoTienda } from "./crear-pedido";
import { DB_URL } from "./limpieza";
import { avisosDe, consultaPg, enTransaccion } from "./pedido-confiable";
import { payloadPedido } from "./siembra";

export type Fila = Record<string, unknown>;
const DB = admin();

/**
 * Los de 3a con el nombre que usan las pruebas de 3b (no se duplican):
 * `sql` = consulta como `postgres` que se confirma; `revertido` = transacción
 * que SIEMPRE se revierte (para cambiar `configuracion` sin que la vean las
 * suites en paralelo); `avisosDePedido` = avisos del pedido en orden.
 */
export const sql = consultaPg;
export const revertido = enTransaccion;
export const avisosDePedido = avisosDe;

/** `crear_pedido` por SQL dentro de `c`; con `authUid` actúa como la sesión de esa clienta. */
export async function crearPedidoSql(
  c: Client,
  payload: Fila,
  authUid: string | null = null,
): Promise<Fila> {
  if (authUid) {
    await c.query("select set_config('request.jwt.claims', $1, true)", [
      JSON.stringify({ sub: authUid, role: "authenticated" }),
    ]);
  }
  const { rows } = await c.query<{ r: Fila }>(
    "select public.crear_pedido($1::jsonb) as r",
    [JSON.stringify(payload)],
  );
  return rows[0].r;
}

/**
 * Compra con Mercado Pago. La bandera `mercadopago.activo` se enciende SOLO
 * dentro de la transacción que crea el pedido y se deja como estaba antes del
 * commit: las demás suites nunca la ven encendida.
 */
export async function crearPedidoMercadoPago(
  payload: Fila,
  authUid: string | null = null,
): Promise<Fila & { numero: string }> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    const { rows } = await c.query<{ valor: unknown }>(
      "select valor from public.configuracion where clave = 'mercadopago' for update",
    );
    await c.query(
      `update public.configuracion set valor = '{"activo": true}'::jsonb where clave = 'mercadopago'`,
    );
    const r = await crearPedidoSql(c, { ...payload, metodo_pago: "mercadopago" }, authUid);
    await c.query(
      "update public.configuracion set valor = $1::jsonb where clave = 'mercadopago'",
      [JSON.stringify(rows[0].valor)],
    );
    await c.query("commit");
    return r as Fila & { numero: string };
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    await c.end();
  }
}

/**
 * Atrasa el reloj de un pedido `horas`: su `creado_en` y el `vence_en` de sus
 * pagos pendientes. Desde la 0036 el plazo vive en el pago, así que envejecer
 * solo `pedidos.creado_en` ya no lo vence.
 */
export async function envejecerPedido(pedidoId: string, horas: number): Promise<void> {
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query(
      "update public.pedidos set creado_en = creado_en - make_interval(hours => $2::int) where id = $1",
      [pedidoId, horas],
    );
    await c.query(
      "update public.pagos set vence_en = vence_en - make_interval(hours => $2::int) where pedido_id = $1 and estado = 'pendiente'",
      [pedidoId, horas],
    );
  } finally {
    await c.end();
  }
}

/**
 * Cancela un pedido directo en la BD con el origen dado, como lo dejaría el
 * proceso que corresponde. NO libera la reserva de contado: úsalo solo donde el
 * inventario no importa.
 */
export async function cancelarComo(
  pedidoId: string,
  origen: "plazo" | "proveedor" | "clienta" | "panel",
): Promise<void> {
  await sql(
    `update public.pedidos
        set estado = 'cancelado', cancelado_origen = $2, cancelado_en = now(),
            motivo_cancelacion = 'Cancelado por la prueba'
      where id = $1`,
    [pedidoId, origen],
  );
}

export interface PedidoCreado {
  numero: string;
  id: string;
  /** Pago inicial (concepto completo o anticipo). */
  pagoId: string;
  respuesta: Fila;
}

/** Completa la respuesta de `crear_pedido` con el id del pedido y de su pago inicial. */
export async function idsDe(respuesta: Fila): Promise<PedidoCreado> {
  const numero = respuesta.numero as string;
  const { data: p, error } = await DB.from("pedidos")
    .select("id")
    .eq("numero", numero)
    .single();
  if (error || !p) throw new Error(`pedido ${numero}: ${error?.message}`);
  const { data: pg, error: e2 } = await DB.from("pagos")
    .select("id")
    .eq("pedido_id", p.id)
    .in("concepto", ["completo", "anticipo"])
    .order("creado_en")
    .limit(1)
    .single();
  if (e2 || !pg) throw new Error(`pago de ${numero}: ${e2?.message}`);
  return { numero, id: p.id as string, pagoId: pg.id as string, respuesta };
}

/**
 * Crea un pedido por la RPC como la tienda web: service role y, si `sb` trae la sesión de una
 * clienta, su auth_uid (B7 T2). Lanza Error con el código si falla.
 */
export async function pedir(
  items: { variante_id: string; cantidad: number; anticipo?: number | null }[],
  opts: NonNullable<Parameters<typeof payloadPedido>[1]> & {
    sb?: SupabaseClient;
    extra?: Fila;
  } = {},
): Promise<PedidoCreado> {
  const { sb, extra = {}, ...resto } = opts;
  const r = await crearPedidoComoTienda({ ...payloadPedido(items, resto), ...extra }, sb);
  if (r.error) throw new Error(r.error.message);
  return idsDe(r.data as Fila);
}

async function una(tabla: string, id: string): Promise<Fila> {
  const { data, error } = await DB.from(tabla).select("*").eq("id", id).single();
  if (error || !data) throw new Error(`${tabla} ${id}: ${error?.message}`);
  return data as Fila;
}

export const pedidoDe = (id: string) => una("pedidos", id);
export const pagoDe = (id: string) => una("pagos", id);

/** Ids de la ronda abierta (comprobantes en revisión) de un pago. */
export async function rondaDe(pagoId: string): Promise<string[]> {
  const { data, error } = await DB.from("comprobantes")
    .select("id")
    .eq("pago_id", pagoId)
    .eq("estado_revision", "en_revision")
    .order("id");
  if (error) throw new Error(error.message);
  return (data ?? []).map((c) => c.id as string);
}

export async function comprobantesDe(pagoId: string): Promise<Fila[]> {
  const { data, error } = await DB.from("comprobantes")
    .select("*")
    .eq("pago_id", pagoId)
    .order("subido_en");
  if (error) throw new Error(error.message);
  return (data ?? []) as Fila[];
}

export async function compensacionesDe(pedidoId: string): Promise<Fila[]> {
  const { data, error } = await DB.from("compensaciones")
    .select("*")
    .eq("pedido_id", pedidoId)
    .order("creado_en");
  if (error) throw new Error(error.message);
  return (data ?? []) as Fila[];
}

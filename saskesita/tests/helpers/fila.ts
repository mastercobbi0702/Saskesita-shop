/**
 * Helpers de la fase 5 · fila de preventa (spec preventas §3, D6).
 * NO importan Vitest: los usan también los e2e (Playwright).
 * Lo que crean lleva la MARCA de la corrida y lo borra `limpiarTodo()`.
 */
import type { UsuarioPrueba } from "./clientes";
import { crearPedidoComoTienda } from "./crear-pedido";
import { MARCA } from "./entorno";
import { conComprobante, consultaPg } from "./pedido-confiable";
import { pedir, type PedidoCreado } from "./pedido-y-pago";
import { crearVariante, payloadPedido } from "./siembra";

let nRef = 0;

export interface PreventaProducto {
  productoId: string;
  varianteId: string;
}

/** Producto de preventa (anticipo 50 %, fecha a +60 días) con stock 0 salvo que se diga otra cosa. */
export async function crearPreventaProducto(
  o: { precio?: number; cupo?: number | null; limite?: number | null; cierreEn?: string | null; stock?: number } = {},
): Promise<PreventaProducto> {
  const v = await crearVariante({ precio: o.precio ?? 1000, stock: o.stock ?? 0, esPreventa: true, anticipoPct: 50 });
  await consultaPg(
    `update public.productos
        set preventa_cupo = $2, preventa_limite_por_persona = $3, preventa_cierre_en = $4
      where id = $1`,
    [v.productoId, o.cupo ?? null, o.limite ?? null, o.cierreEn ?? null],
  );
  return { productoId: v.productoId, varianteId: v.varianteId };
}

/**
 * B7 T8: otra variante (talla «U», el color que se diga) del mismo producto, con su inventario.
 * `precio` = `precio_override` (null = el precio del producto). Para las preventas con varias
 * variantes: el cupo es del producto y la llegada, de cada variante.
 */
export async function agregarVariante(
  productoId: string,
  o: { color: string; precio?: number | null; stock?: number },
): Promise<string> {
  const [v] = await consultaPg<{ id: string }>(
    `insert into public.variantes (producto_id, talla, color, sku, activo, precio_override)
     select p.id, 'U', $2, p.slug || '-' || lower($2), true, $3 from public.productos p where p.id = $1
     returning id`,
    [productoId, o.color, o.precio ?? null],
  );
  await consultaPg("insert into public.inventario (variante_id, stock_actual, stock_reservado) values ($1, $2, 0)", [
    v.id,
    o.stock ?? 0,
  ]);
  return v.id;
}

type OpcionesPedido = NonNullable<Parameters<typeof pedir>[1]>;

/** Pedido (anon) de `cantidad` piezas de la variante, con su anticipo SIN verificar. Lanza con el código si falla. */
export function apartar(varianteId: string, cantidad = 1, opts: OpcionesPedido = {}): Promise<PedidoCreado> {
  return pedir([{ variante_id: varianteId, cantidad }], opts);
}

/** Igual que `apartar`, pero devuelve `{data, error}` para leer `error.details`. */
export async function intentarApartar(
  varianteId: string,
  cantidad = 1,
  opts: { email?: string; extra?: Record<string, unknown> } = {},
): Promise<{ data: unknown; error: { message: string; details?: string | null } | null }> {
  const payload = { ...payloadPedido([{ variante_id: varianteId, cantidad }], { email: opts.email }), ...(opts.extra ?? {}) };
  return crearPedidoComoTienda(payload);
}

/** La dueña aprueba el anticipo por la vía del panel: comprobante en revisión + aprobar_revision (3b). */
export async function verificar(jefa: UsuarioPrueba, p: PedidoCreado): Promise<void> {
  const comp = await conComprobante(p.pagoId);
  const [g] = await consultaPg<{ monto: string }>("select monto from public.pagos where id = $1", [p.pagoId]);
  const r = await jefa.sb.rpc("aprobar_revision", {
    p_pago_id: p.pagoId,
    p_comprobante_ids: [comp],
    p_monto_recibido: Number(g.monto),
    p_referencia: `${MARCA}-f5-${nRef++}`,
  });
  if (r.error) throw new Error(`verificar ${p.numero}: ${r.error.message}`);
}

/** Pedido en la fila: creado y con el anticipo verificado (queda en preventa_anticipo). */
export async function enFila(jefa: UsuarioPrueba, varianteId: string, cantidad = 1): Promise<PedidoCreado> {
  const p = await apartar(varianteId, cantidad);
  await verificar(jefa, p);
  return p;
}

export interface RenglonFila {
  id: string;
  cantidad: number;
  piezas_apartadas: number;
  llegada: boolean;
  saltado: boolean;
  cancelado: boolean;
}

/** El renglón de esa variante en ese pedido. */
export async function renglonDe(pedidoId: string, varianteId: string): Promise<RenglonFila> {
  const [r] = await consultaPg<RenglonFila>(
    `select id, cantidad, piezas_apartadas, llegada_registrada_en is not null as llegada,
            saltado_en is not null as saltado, cancelado_en is not null as cancelado
       from public.pedido_items where pedido_id = $1 and variante_id = $2`,
    [pedidoId, varianteId],
  );
  return r;
}

/**
 * Suma piezas al inventario por SQL, sin pasar por la llegada (no reparte nada):
 * deja piezas disponibles para probar «Repartir» y el botón del detalle.
 */
export async function sumarStock(varianteId: string, n: number): Promise<void> {
  await consultaPg("update public.inventario set stock_actual = stock_actual + $2 where variante_id = $1", [varianteId, n]);
}

/** stock_actual − stock_reservado de la variante. */
export async function disponible(varianteId: string): Promise<number> {
  const [r] = await consultaPg<{ d: number }>(
    "select (stock_actual - stock_reservado)::int as d from public.inventario where variante_id = $1",
    [varianteId],
  );
  return r.d;
}

/** Vive en `siembra.ts` (B2 T8: `payloadPedido` lo usa con contra entrega); se reexporta aquí. */
export { telefonoPrueba } from "./siembra";

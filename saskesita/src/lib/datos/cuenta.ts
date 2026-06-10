import { createClient } from "@/lib/supabase/server";
import type {
  ClienteRow,
  DireccionRow,
  MovimientoPuntosRow,
  PagoRow,
  PedidoItemRow,
  PedidoRow,
  SaldoAFavorRow,
} from "@/types/database";

/**
 * Lectura de datos del área de cuenta del cliente (lado servidor, sesión).
 * Las políticas RLS garantizan que cada consulta devuelve SOLO lo del cliente
 * autenticado, por eso no filtramos por id aquí.
 *
 * Todas las funciones manejan el error devolviendo valores vacíos / null
 * (no lanzan), para que las páginas rendericen un estado vacío amable.
 */

/** Pedido con sus renglones y pagos embebidos. */
export type PedidoConDetalle = PedidoRow & {
  pedido_items: PedidoItemRow[];
  pagos: PagoRow[];
};

/** Cliente del usuario autenticado (o null si aún no tiene ficha). */
export async function obtenerMiCliente(): Promise<ClienteRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clientes")
    .select("*")
    .maybeSingle();
  if (error) return null;
  return (data as ClienteRow | null) ?? null;
}

/** Historial de pedidos del cliente, con renglones y pagos, más reciente primero. */
export async function listarMisPedidos(): Promise<PedidoConDetalle[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("pedidos")
    .select("*, pedido_items(*), pagos(*)")
    .order("creado_en", { ascending: false });
  if (error || !data) return [];
  return data as PedidoConDetalle[];
}

/** Un pedido del cliente por su número, con renglones y pagos (o null). */
export async function obtenerMiPedido(
  numero: string,
): Promise<PedidoConDetalle | null> {
  const supabase = await createClient();
  // El RLS (pedidos_select_propios) limita el resultado al pedido del cliente
  // autenticado; si no es suyo o no existe, `data` viene null.
  const { data } = await supabase
    .from("pedidos")
    .select("*, pedido_items(*), pagos(*)")
    .eq("numero", numero)
    .maybeSingle();
  return (data as PedidoConDetalle | null) ?? null;
}

/** Saldo de puntos del cliente (0 si no hay fila). */
export async function obtenerMisPuntos(): Promise<number> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cuenta_puntos")
    .select("puntos")
    .maybeSingle();
  if (error || !data) return 0;
  return (data as { puntos: number }).puntos ?? 0;
}

/** Movimientos de puntos del cliente, más reciente primero. */
export async function listarMovimientosPuntos(): Promise<MovimientoPuntosRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("movimientos_puntos")
    .select("*")
    .order("creado_en", { ascending: false });
  if (error || !data) return [];
  return data as MovimientoPuntosRow[];
}

/** Saldos a favor del cliente, más reciente primero. */
export async function listarMisSaldos(): Promise<SaldoAFavorRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saldos_a_favor")
    .select("*")
    .order("creado_en", { ascending: false });
  if (error || !data) return [];
  return data as SaldoAFavorRow[];
}

/** Direcciones guardadas del cliente. */
export async function listarMisDirecciones(): Promise<DireccionRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("direcciones").select("*");
  if (error || !data) return [];
  return data as DireccionRow[];
}

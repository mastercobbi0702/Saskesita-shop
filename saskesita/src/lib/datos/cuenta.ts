import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import type {
  ClienteRow,
  DireccionRow,
  MovimientoPuntosRow,
  PedidoItemRow,
  PedidoRow,
  SaldoAFavorRow,
} from "@/types/database";

/**
 * Lectura de datos del área de cuenta de la clienta (lado servidor, sesión).
 * Cada consulta filtra por la ficha de la usuaria con sesión (`miClienteId`):
 * la RLS ya no basta, porque el personal (0045 §1) lee lo de todas las
 * clientas y la administradora que abre /cuenta vería pedidos, saldos, puntos
 * y direcciones ajenos. Sin sesión o sin ficha no se consulta nada. El detalle
 * de un pedido ya no se lee aquí: es «Mi pedido» (`src/lib/mi-pedido/leer.ts`).
 *
 * Todas las funciones manejan el error devolviendo valores vacíos / null
 * (no lanzan), para que las páginas rendericen un estado vacío amable.
 */

/** Pedido con renglones, sin pagos ni comprobantes: para las listas. */
export type PedidoResumen = PedidoRow & {
  pedido_items: PedidoItemRow[];
};

/**
 * Resultado paginado genérico de un listado del área de cuenta.
 * `filas` es la página actual y `total` el conteo exacto (para la paginación).
 */
export interface Pagina<T> {
  filas: T[];
  total: number;
}

/** Filas por página en los listados de "Mi cuenta" (mismo valor que el panel). */
export const POR_PAGINA_CUENTA = 20;

/** Calcula el rango [desde, hasta] (inclusivo) para `.range()` de una página. */
function rango(pagina: number, porPagina = POR_PAGINA_CUENTA) {
  const desde = paginaSegura(pagina) * porPagina;
  return { desde, hasta: desde + porPagina - 1 };
}

/** Id de la usuaria con sesión (validado con Auth), una vez por render. */
const miUsuarioId = cache(async (): Promise<string | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
});

/**
 * Id de la ficha (`clientes.id`) de la usuaria con sesión, o null si no hay
 * sesión o aún no tiene ficha. En `cache` de React, como `obtenerUsuarioAdmin`:
 * las lecturas de una misma página la piden y se busca una sola vez.
 */
export const miClienteId = cache(async (): Promise<string | null> => {
  const uid = await miUsuarioId();
  if (!uid) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clientes")
    .select("id")
    .eq("auth_user_id", uid)
    .maybeSingle();
  if (error || !data) return null;
  return (data as { id: string }).id;
});

/** Ficha de la usuaria con sesión (o null si no hay sesión o aún no tiene ficha). */
export async function obtenerMiCliente(): Promise<ClienteRow | null> {
  const uid = await miUsuarioId();
  if (!uid) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clientes")
    .select("*")
    .eq("auth_user_id", uid)
    .maybeSingle();
  if (error) return null;
  return (data as ClienteRow | null) ?? null;
}

// Select LIGERO para las listas: pedido + renglones, SIN pagos ni comprobantes.
const SELECT_PEDIDO_RESUMEN = "*, pedido_items(*)";

/** Historial de pedidos del cliente SIN pagos (para la lista), reciente primero. */
export async function listarMisPedidosResumen(
  pagina = 0,
): Promise<Pagina<PedidoResumen>> {
  const id = await miClienteId();
  if (!id) return { filas: [], total: 0 };
  const supabase = await createClient();
  const { desde, hasta } = rango(pagina);
  const { data, error, count } = await supabase
    .from("pedidos")
    .select(SELECT_PEDIDO_RESUMEN, { count: "exact" })
    .eq("cliente_id", id)
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false }) // B7-ter T2 ([35]): desempate entre páginas, como listarPedidos
    .range(desde, hasta);
  if (error || !data) return { filas: [], total: 0 };
  return { filas: data as unknown as PedidoResumen[], total: count ?? 0 };
}

/** Saldo de puntos del cliente (0 si no hay fila). */
export async function obtenerMisPuntos(): Promise<number> {
  const id = await miClienteId();
  if (!id) return 0;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("cuenta_puntos")
    .select("puntos")
    .eq("cliente_id", id)
    .maybeSingle();
  if (error || !data) return 0;
  return (data as { puntos: number }).puntos ?? 0;
}

/** Movimientos de puntos del cliente, más reciente primero. */
export async function listarMovimientosPuntos(
  pagina = 0,
): Promise<Pagina<MovimientoPuntosRow>> {
  const id = await miClienteId();
  if (!id) return { filas: [], total: 0 };
  const supabase = await createClient();
  const { desde, hasta } = rango(pagina);
  const { data, error, count } = await supabase
    .from("movimientos_puntos")
    .select("*", { count: "exact" })
    .eq("cliente_id", id)
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false }) // B7-ter T2 ([35]): desempate entre páginas, como listarPedidos
    .range(desde, hasta);
  if (error || !data) return { filas: [], total: 0 };
  return { filas: data as MovimientoPuntosRow[], total: count ?? 0 };
}

/** Saldos a favor del cliente, más reciente primero (vigentes y vencidos). */
export async function listarMisSaldos(): Promise<SaldoAFavorRow[]> {
  const id = await miClienteId();
  if (!id) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saldos_a_favor")
    .select("*")
    .eq("cliente_id", id)
    .order("creado_en", { ascending: false });
  if (error || !data) return [];
  return data as SaldoAFavorRow[];
}

/** Direcciones guardadas del cliente. */
export async function listarMisDirecciones(): Promise<DireccionRow[]> {
  const id = await miClienteId();
  if (!id) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("direcciones")
    .select("*")
    .eq("cliente_id", id);
  if (error || !data) return [];
  return data as DireccionRow[];
}

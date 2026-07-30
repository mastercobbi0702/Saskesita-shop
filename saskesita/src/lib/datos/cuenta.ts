import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import type {
  ClienteRow,
  ComprobanteRow,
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

/** Pago con sus comprobantes embebidos (un pago puede tener 0..N comprobantes). */
export type PagoConComprobante = PagoRow & {
  comprobantes: ComprobanteRow[];
};

/**
 * Pedido con sus renglones y pagos embebidos.
 *
 * `PedidoRow` ya incluye `preventa_lista_en` (0014): la UI de `/cuenta/preventas`
 * sabe si la preventa está lista para liquidar cuando es `!= null`. Cada pago
 * trae su `concepto` (`'saldo'` = liquidación) y sus `comprobantes`, para saber
 * si hay un pago de saldo pendiente/aprobado y si ya se subió comprobante.
 */
export type PedidoConDetalle = PedidoRow & {
  pedido_items: PedidoItemRow[];
  pagos: PagoConComprobante[];
};

/**
 * Pedido con renglones pero SIN pagos ni comprobantes: para la lista de
 * historial, que no los muestra. Traer el subárbol `pagos(*, comprobantes(*))`
 * de cada fila era over-fetch (ver `listarMisPedidosResumen`).
 */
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

// Select reutilizable: pedido + renglones + pagos (con su concepto) + el
// comprobante embebido de cada pago. El RLS limita todo a lo del cliente.
const SELECT_PEDIDO_DETALLE = "*, pedido_items(*), pagos(*, comprobantes(*))";

/** Historial de pedidos del cliente, con renglones y pagos, más reciente primero. */
export async function listarMisPedidos(
  pagina = 0,
): Promise<Pagina<PedidoConDetalle>> {
  const supabase = await createClient();
  const { desde, hasta } = rango(pagina);
  const { data, error, count } = await supabase
    .from("pedidos")
    .select(SELECT_PEDIDO_DETALLE, { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);
  if (error || !data) return { filas: [], total: 0 };
  return { filas: data as unknown as PedidoConDetalle[], total: count ?? 0 };
}

// Select LIGERO para la lista de historial: pedido + renglones, SIN el subárbol
// pagos(*, comprobantes(*)). Evita traer los pagos de hasta 20 pedidos por
// página cuando la lista no los muestra (los pagos solo los usa /cuenta/preventas).
const SELECT_PEDIDO_RESUMEN = "*, pedido_items(*)";

/** Historial de pedidos del cliente SIN pagos (para la lista), reciente primero. */
export async function listarMisPedidosResumen(
  pagina = 0,
): Promise<Pagina<PedidoResumen>> {
  const supabase = await createClient();
  const { desde, hasta } = rango(pagina);
  const { data, error, count } = await supabase
    .from("pedidos")
    .select(SELECT_PEDIDO_RESUMEN, { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);
  if (error || !data) return { filas: [], total: 0 };
  return { filas: data as unknown as PedidoResumen[], total: count ?? 0 };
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
    .select(SELECT_PEDIDO_DETALLE)
    .eq("numero", numero)
    .maybeSingle();
  return (data as unknown as PedidoConDetalle | null) ?? null;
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
export async function listarMovimientosPuntos(
  pagina = 0,
): Promise<Pagina<MovimientoPuntosRow>> {
  const supabase = await createClient();
  const { desde, hasta } = rango(pagina);
  const { data, error, count } = await supabase
    .from("movimientos_puntos")
    .select("*", { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);
  if (error || !data) return { filas: [], total: 0 };
  return { filas: data as MovimientoPuntosRow[], total: count ?? 0 };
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

/**
 * Estado de liquidación de una preventa, derivado para la UI a partir de un
 * `PedidoConDetalle`. Evita que la página recalcule la lógica de negocio.
 */
export interface EstadoLiquidacionPreventa {
  /** Saldo total pendiente de los renglones de preventa del pedido. */
  saldoPendiente: number;
  /** ¿El admin marcó la preventa lista para liquidar? (`preventa_lista_en != null`). */
  listaParaLiquidar: boolean;
  /** El pago de saldo más reciente (concepto='saldo'), o null si aún no se generó. */
  pagoSaldo: PagoConComprobante | null;
  /** ¿Hay un pago de saldo en estado 'pendiente'? */
  saldoPagoPendiente: boolean;
  /** ¿El pago de saldo ya fue 'aprobado'? (preventa liquidada). */
  saldoPagoAprobado: boolean;
  /** ¿El pago de saldo pendiente ya tiene comprobante subido? */
  tieneComprobante: boolean;
}

/**
 * Deriva el estado de liquidación de la preventa de un pedido. La UI de
 * `/cuenta/preventas` lo usa para decidir qué botón mostrar (liquidar / subir
 * comprobante / en revisión / liquidada).
 */
export function estadoLiquidacionPreventa(
  pedido: PedidoConDetalle,
): EstadoLiquidacionPreventa {
  const saldoPendiente = (pedido.pedido_items ?? [])
    .filter((it) => it.es_preventa)
    .reduce((acc, it) => acc + (it.saldo_monto ?? 0), 0);

  // Pago de saldo más reciente (puede no existir aún).
  const pagosSaldo = (pedido.pagos ?? [])
    .filter((p) => p.concepto === "saldo")
    .sort((a, b) => (a.creado_en < b.creado_en ? 1 : -1));
  const pagoSaldo = pagosSaldo[0] ?? null;

  return {
    saldoPendiente,
    listaParaLiquidar: pedido.preventa_lista_en != null,
    pagoSaldo,
    saldoPagoPendiente: pagoSaldo?.estado === "pendiente",
    saldoPagoAprobado: pagoSaldo?.estado === "aprobado",
    tieneComprobante: (pagoSaldo?.comprobantes?.length ?? 0) > 0,
  };
}

import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";
import { agruparVentasPorMes, type FilaVentasMes, type MesVentas } from "@/lib/reportes/ventas";
import type { EstadoPedido, EstadoProducto } from "@/types/database";

/**
 * Capa de lectura de los reportes del panel de administración (lado servidor).
 *
 * La administradora lee TODO gracias a las políticas RLS `*_admin_all`
 * (basadas en `es_admin()`), por lo que basta con el cliente normal de
 * servidor (anon key + sesión). Solo lecturas; las escrituras de la sección
 * de configuración viven en `acciones-config.ts`.
 *
 * Supabase (PostgREST) no expone agregaciones arbitrarias, así que aquí se
 * traen las columnas necesarias y se agregan en memoria. Para el volumen de
 * una tienda pequeña es más que suficiente y mantiene el tipado estricto.
 */

// Umbral de stock que se considera "bajo" en el inventario (≤ este valor).
// Re-exportado desde la constante compartida para que los consumidores que ya
// lo importan desde este módulo (páginas del panel) sigan funcionando.
export { UMBRAL_STOCK_BAJO };

// Estados de pedido que cuentan como "venta" para ingresos: ya cobrados.
// Incluye los estados operativos en tránsito (`en_preparacion`, `en_reparto`):
// son pedidos YA pagados, así que el ingreso no debe oscilar según en qué punto
// del flujo logístico se encuentren.
const ESTADOS_VENTA: EstadoPedido[] = [
  "pagado",
  "en_preparacion",
  "enviado",
  "en_reparto",
  "entregado",
];

const ESTADOS_PEDIDO: EstadoPedido[] = [
  "pendiente_pago",
  "por_validar",
  "pagado",
  "preventa_anticipo",
  "en_preparacion",
  "enviado",
  "en_reparto",
  "entregado",
  "cancelado",
];

// ---------------------------------------------------------------------------
// 1) Reporte de ventas / ingresos
// ---------------------------------------------------------------------------

/** Métricas de ventas e ingresos sobre pedidos ya pagados. */
export interface ReporteVentas {
  /** Suma de `total` de pedidos pagados/enviados/entregados. */
  totalVendido: number;
  /** Nº de pedidos que cuentan como venta. */
  numPedidos: number;
  /** Ticket promedio (totalVendido / numPedidos, 0 si no hay ventas). */
  ticketPromedio: number;
}

interface PedidoVentaRow {
  total: number;
  estado: EstadoPedido;
}

/** Total vendido, nº de pedidos pagados y ticket promedio. */
export async function reporteVentas(): Promise<ReporteVentas> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("pedidos")
    .select("total, estado")
    .in("estado", ESTADOS_VENTA);

  if (error || !data) {
    return { totalVendido: 0, numPedidos: 0, ticketPromedio: 0 };
  }

  const filas = data as PedidoVentaRow[];
  const totalVendido = filas.reduce((s, p) => s + p.total, 0);
  const numPedidos = filas.length;
  const ticketPromedio = numPedidos > 0 ? totalVendido / numPedidos : 0;

  return { totalVendido, numPedidos, ticketPromedio };
}

// ---------------------------------------------------------------------------
// 2) Reporte de productos / inventario
// ---------------------------------------------------------------------------

/** Un producto del ranking de más vendidos (por unidades). */
export interface TopProducto {
  nombre: string;
  unidades: number;
}

/** Métricas de catálogo e inventario. */
export interface ReporteProductos {
  /** Conteo de productos por estado de publicación. */
  productosPorEstado: Record<EstadoProducto, number>;
  /** Total de productos del catálogo. */
  totalProductos: number;
  /** Suma de piezas en inventario. */
  piezasTotales: number;
  /** Variantes con stock bajo (≤ umbral). */
  variantesStockBajo: number;
  /** Top de productos por unidades vendidas (renglones de pedido). */
  topProductos: TopProducto[];
}

interface ProductoEstadoRow {
  estado: EstadoProducto;
}

interface PedidoItemVendidoRow {
  producto_nombre: string;
  cantidad: number;
}

const ESTADOS_PRODUCTO: EstadoProducto[] = ["borrador", "activo", "inactivo"];

function estadosProductoVacio(): Record<EstadoProducto, number> {
  return ESTADOS_PRODUCTO.reduce(
    (acc, e) => {
      acc[e] = 0;
      return acc;
    },
    {} as Record<EstadoProducto, number>,
  );
}

/** Productos por estado, piezas en inventario, stock bajo y top de ventas. */
export async function reporteProductos(): Promise<ReporteProductos> {
  const supabase = await createClient();

  const [productosRes, inventarioRes, itemsRes] = await Promise.all([
    supabase.from("productos").select("estado"),
    supabase.from("inventario").select("stock_actual"),
    supabase.from("pedido_items").select("producto_nombre, cantidad"),
  ]);

  const productosPorEstado = estadosProductoVacio();
  const productos = (productosRes.data ?? []) as ProductoEstadoRow[];
  for (const p of productos) {
    productosPorEstado[p.estado] = (productosPorEstado[p.estado] ?? 0) + 1;
  }

  const inventario = (inventarioRes.data ?? []) as { stock_actual: number }[];
  const piezasTotales = inventario.reduce((s, i) => s + i.stock_actual, 0);
  const variantesStockBajo = inventario.filter(
    (i) => i.stock_actual <= UMBRAL_STOCK_BAJO,
  ).length;

  // Top de productos por unidades vendidas (suma de cantidades por nombre).
  const items = (itemsRes.data ?? []) as PedidoItemVendidoRow[];
  const unidadesPorProducto = new Map<string, number>();
  for (const it of items) {
    unidadesPorProducto.set(
      it.producto_nombre,
      (unidadesPorProducto.get(it.producto_nombre) ?? 0) + it.cantidad,
    );
  }
  const topProductos: TopProducto[] = Array.from(unidadesPorProducto.entries())
    .map(([nombre, unidades]) => ({ nombre, unidades }))
    .sort((a, b) => b.unidades - a.unidades)
    .slice(0, 5);

  return {
    productosPorEstado,
    totalProductos: productos.length,
    piezasTotales,
    variantesStockBajo,
    topProductos,
  };
}

// ---------------------------------------------------------------------------
// 3) Reporte de pedidos / envíos
// ---------------------------------------------------------------------------

/** Métricas de pedidos y envíos. */
export interface ReportePedidos {
  /** Conteo de pedidos por estado. */
  pedidosPorEstado: Record<EstadoPedido, number>;
  /** Total de pedidos (todos los estados). */
  totalPedidos: number;
  /** Pedidos pendientes de validación (estado `por_validar`). */
  porValidar: number;
  /** Pedidos enviados (estado `enviado`). */
  enviados: number;
}

interface PedidoEstadoRow {
  estado: EstadoPedido;
}

function estadosPedidoVacio(): Record<EstadoPedido, number> {
  return ESTADOS_PEDIDO.reduce(
    (acc, e) => {
      acc[e] = 0;
      return acc;
    },
    {} as Record<EstadoPedido, number>,
  );
}

/** Conteo de pedidos por estado, pendientes por validar y enviados. */
export async function reportePedidos(): Promise<ReportePedidos> {
  const supabase = await createClient();

  const { data, error } = await supabase.from("pedidos").select("estado");

  const pedidosPorEstado = estadosPedidoVacio();
  if (error || !data) {
    return {
      pedidosPorEstado,
      totalPedidos: 0,
      porValidar: 0,
      enviados: 0,
    };
  }

  const filas = data as PedidoEstadoRow[];
  for (const p of filas) {
    pedidosPorEstado[p.estado] = (pedidosPorEstado[p.estado] ?? 0) + 1;
  }

  return {
    pedidosPorEstado,
    totalPedidos: filas.length,
    porValidar: pedidosPorEstado.por_validar,
    enviados: pedidosPorEstado.enviado,
  };
}

// ---------------------------------------------------------------------------
// 4) Reporte de clientes
// ---------------------------------------------------------------------------

/** Métricas de la base de clientes. */
export interface ReporteClientes {
  /** Nº total de clientes registrados. */
  totalClientes: number;
  /** Clientes con al menos un pedido asociado. */
  conPedidos: number;
}

/** Total de clientes y cuántos tienen al menos un pedido. */
export async function reporteClientes(): Promise<ReporteClientes> {
  const supabase = await createClient();

  const [clientesRes, pedidosRes] = await Promise.all([
    supabase.from("clientes").select("id"),
    supabase.from("pedidos").select("cliente_id"),
  ]);

  const clientes = (clientesRes.data ?? []) as { id: string }[];
  const pedidos = (pedidosRes.data ?? []) as { cliente_id: string | null }[];

  const idsConPedido = new Set<string>();
  for (const p of pedidos) {
    if (p.cliente_id) idsConPedido.add(p.cliente_id);
  }

  return {
    totalClientes: clientes.length,
    conPedidos: idsConPedido.size,
  };
}

// ---------------------------------------------------------------------------
// Listado de clientes (sección "Clientes")
// ---------------------------------------------------------------------------

/** Fila de la lista de clientes con su nº de pedidos. */
export interface FilaCliente {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creadoEn: string;
  numPedidos: number;
}

interface ClienteListaRow {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creado_en: string;
  // Conteo agregado del lado de la BD vía el embed `pedidos(count)` de PostgREST.
  // Llega como `[{ count: n }]` (arreglo con un único objeto agregado).
  pedidos: { count: number }[] | null;
}

/**
 * Lista de clientes (más recientes primero) con el nº de pedidos de cada uno.
 * El conteo de pedidos se hace EN LA BD con el embed agregado de PostgREST
 * (`pedidos(count)`), que aprovecha la FK `pedidos.cliente_id -> clientes.id`.
 * Así NO se trae toda la tabla `pedidos` a memoria: cada fila ya viene con su
 * conteo (PERF-06).
 *
 * Paginada vía `pagina` (0-indexada) y `porPagina`: solo se trae la página de
 * clientes (con count exact) y su agregado de pedidos.
 */
export async function listarClientes(
  pagina = 0,
  porPagina = 25,
): Promise<{ filas: FilaCliente[]; total: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;

  const clientesRes = await supabase
    .from("clientes")
    .select("id, nombre, email, telefono, creado_en, pedidos(count)", {
      count: "exact",
    })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);

  if (clientesRes.error || !clientesRes.data) return { filas: [], total: 0 };

  const filas = (clientesRes.data as unknown as ClienteListaRow[]).map((c) => ({
    id: c.id,
    nombre: c.nombre,
    email: c.email,
    telefono: c.telefono,
    creadoEn: c.creado_en,
    numPedidos: c.pedidos?.[0]?.count ?? 0,
  }));

  return { filas, total: clientesRes.count ?? 0 };
}

// ---------------------------------------------------------------------------
// Lectura de configuración (sección "Configuración")
// ---------------------------------------------------------------------------

/** Mapa clave → valor jsonb de la tabla `configuracion`. */
export type MapaConfig = Record<string, unknown>;

interface ConfigFila {
  clave: string;
  valor: unknown;
}

/**
 * Lee todas las filas de `configuracion` y devuelve un mapa clave → valor.
 * El consumidor castea cada valor a la forma que espera (con validación),
 * ya que el jsonb llega como `unknown`.
 */
export async function obtenerConfiguracion(): Promise<MapaConfig> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("configuracion")
    .select("clave, valor");

  if (error || !data) return {};

  const mapa: MapaConfig = {};
  for (const fila of data as ConfigFila[]) {
    mapa[fila.clave] = fila.valor;
  }
  return mapa;
}

// ---------------------------------------------------------------------------
// 5) Ventas por mes y por tipo (fase 6, spec panel-hoy §1 «Métricas»)
// ---------------------------------------------------------------------------

/** `null` = no se pudo leer (la página lo dice; no lo confunde con «sin ventas»). */
export async function ventasPorMes(): Promise<MesVentas[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ventas_por_mes", { p_meses: 12 });
  if (error || !data) return null;
  return agruparVentasPorMes(data as unknown as FilaVentasMes[]);
}

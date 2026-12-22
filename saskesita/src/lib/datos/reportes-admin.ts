import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";
import { agruparVentasPorMes, type FilaVentasMes, type MesVentas } from "@/lib/reportes/ventas";
import {
  agregarVentas,
  CAUSAS_DEVUELTO,
  ESTADOS_DEVUELTO,
  ESTADOS_VENTA,
  type CompensacionVentaRow,
  type PedidoVentaRow,
  type RenglonVentaRow,
  type ReporteVentas,
} from "@/lib/reportes/ventas-agregadas";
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
 * B7 T6 (M7): todas las lecturas van por páginas de 1000 (`leerTodas`, por
 * clave desde la corrida de cierre de B7-bis) y las sumas son funciones puras
 * (`agregarVentas`, `agregarTopProductos`).
 */

// Umbral de stock que se considera "bajo" en el inventario (≤ este valor).
// Re-exportado desde la constante compartida para que los consumidores que ya
// lo importan desde este módulo (páginas del panel) sigan funcionando.
export { UMBRAL_STOCK_BAJO };
// B7-ter T3: la suma pura de «Ventas e ingresos» vive en src/lib/reportes/ventas-agregadas.ts (la usan
// también las pruebas de punta a punta); se vuelve a exportar desde aquí, como antes.
export { agregarVentas, CAUSAS_DEVUELTO, ESTADOS_DEVUELTO, ESTADOS_VENTA };
export type { CompensacionVentaRow, PedidoVentaRow, RenglonVentaRow, ReporteVentas };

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
// Lectura por páginas (B7 T6, M7)
// ---------------------------------------------------------------------------

/** Filas por vuelta: el `max_rows` de PostgREST en Supabase. */
export const PAGINA_REPORTES = 1000;

/** Una vuelta: hasta 1000 filas ordenadas por la clave, las que siguen a `despues` (`null`: desde el principio). */
type Pagina<T> = (despues: string | null) => PromiseLike<{ data: T[] | null; error: unknown }>;

/**
 * Trae TODAS las filas de una consulta en vueltas de 1000. PostgREST corta cada
 * respuesta en `max_rows` (1000) sin avisar: con más de 1000 renglones las sumas
 * de Reportes salían cortas. Se pide hasta que una página llega vacía (así
 * tampoco importa si el servidor corta antes de 1000).
 *
 * Corrida de cierre de B7-bis: cada vuelta pide lo que sigue a la última `clave`
 * leída (`.gt(clave, despues).order(clave)`), ya no «del renglón 1000 en
 * adelante» con `.range()`: si entre dos vueltas entraba una compra o se borraba
 * un pedido antes de ese punto, la lista se recorría y un renglón se contaba dos
 * veces o se saltaba. La clave debe ser única y venir en cada fila. `null` si
 * alguna vuelta falla o llega sin su clave: nunca una suma a medias.
 */
export async function leerTodas<T>(clave: keyof T & string, pagina: Pagina<T>): Promise<T[] | null> {
  const filas: T[] = [];
  let despues: string | null = null;
  for (;;) {
    const { data, error } = await pagina(despues);
    if (error || !data) return null;
    if (data.length === 0) return filas;
    filas.push(...data);
    const ultima = data[data.length - 1][clave];
    if (typeof ultima !== "string") return null;
    despues = ultima;
  }
}

// ---------------------------------------------------------------------------
// 1) Reporte de ventas / ingresos (la suma pura, en src/lib/reportes/ventas-agregadas.ts)
// ---------------------------------------------------------------------------

/**
 * «Ventas e ingresos». `null` si alguna vuelta falla (B7-bis T1, 5a): la página lo dice, nunca
 * un $0.00 falso ni una suma a medias.
 */
export async function reporteVentas(): Promise<ReporteVentas | null> {
  const supabase = await createClient();

  const [pedidos, renglones, compensaciones] = await Promise.all([
    leerTodas<PedidoVentaRow>("id", (despues) => {
      const q = supabase
        .from("pedidos")
        .select("id, estado, subtotal, descuento, envio_costo")
        .in("estado", ESTADOS_VENTA);
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
    leerTodas<RenglonVentaRow & { id: string }>("id", (despues) => {
      const q = supabase
        .from("pedido_items")
        .select("id, pedido_id, es_preventa, precio_unitario, cantidad, cancelado_en, pedidos!inner(estado)")
        .in("pedidos.estado", ESTADOS_VENTA)
        .is("cancelado_en", null);
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
    leerTodas<CompensacionVentaRow & { id: string }>("id", (despues) => {
      const q = supabase
        .from("compensaciones")
        .select("id, pedido_id, causa, estado, monto_de_pago, monto_de_saldo")
        .in("causa", CAUSAS_DEVUELTO)
        .in("estado", ESTADOS_DEVUELTO);
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
  ]);

  if (!pedidos || !renglones || !compensaciones) return null;
  return agregarVentas(pedidos, renglones, compensaciones);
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

export interface PedidoItemVendidoRow {
  producto_nombre: string;
  cantidad: number;
  cancelado_en: string | null;
  /** El pedido del renglón (`pedidos!inner(estado)`). */
  pedidos: { estado: EstadoPedido } | null;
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

/**
 * Pura (B7 T6, M7): el top por unidades vendidas. Solo cuenta lo vendido: el
 * pedido en `ESTADOS_VENTA` (fuera los cancelados —también los vencidos por el
 * plazo—, los que siguen sin pagar y las preventas que solo llevan el anticipo)
 * y el renglón sin cancelar. Empates, en orden alfabético.
 */
export function agregarTopProductos(items: PedidoItemVendidoRow[], limite = 5): TopProducto[] {
  const unidadesPorProducto = new Map<string, number>();
  for (const it of items) {
    if (it.cancelado_en || !it.pedidos || !ESTADOS_VENTA.includes(it.pedidos.estado)) continue;
    unidadesPorProducto.set(it.producto_nombre, (unidadesPorProducto.get(it.producto_nombre) ?? 0) + it.cantidad);
  }
  return Array.from(unidadesPorProducto.entries())
    .map(([nombre, unidades]) => ({ nombre, unidades }))
    .sort((a, b) => b.unidades - a.unidades || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, limite);
}

/** Productos por estado, piezas en inventario, stock bajo y top de ventas. `null` si una vuelta falla (B7-bis T1, 5a). */
export async function reporteProductos(): Promise<ReporteProductos | null> {
  const supabase = await createClient();

  const [productosRes, inventarioRes, itemsRes] = await Promise.all([
    leerTodas<ProductoEstadoRow & { id: string }>("id", (despues) => {
      const q = supabase.from("productos").select("id, estado");
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
    leerTodas<{ variante_id: string; stock_actual: number }>("variante_id", (despues) => {
      const q = supabase.from("inventario").select("variante_id, stock_actual");
      return (despues === null ? q : q.gt("variante_id", despues)).order("variante_id").limit(PAGINA_REPORTES);
    }),
    // Solo los renglones de pedidos vendidos (la base filtra; agregarTopProductos lo vuelve a revisar).
    leerTodas<PedidoItemVendidoRow & { id: string }>("id", (despues) => {
      const q = supabase
        .from("pedido_items")
        .select("id, producto_nombre, cantidad, cancelado_en, pedidos!inner(estado)")
        .in("pedidos.estado", ESTADOS_VENTA)
        .is("cancelado_en", null);
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
  ]);

  if (!productosRes || !inventarioRes || !itemsRes) return null;
  const productosPorEstado = estadosProductoVacio();
  const productos = productosRes;
  for (const p of productos) {
    productosPorEstado[p.estado] = (productosPorEstado[p.estado] ?? 0) + 1;
  }

  const inventario = inventarioRes;
  const piezasTotales = inventario.reduce((s, i) => s + i.stock_actual, 0);
  const variantesStockBajo = inventario.filter(
    (i) => i.stock_actual <= UMBRAL_STOCK_BAJO,
  ).length;

  return {
    productosPorEstado,
    totalProductos: productos.length,
    piezasTotales,
    variantesStockBajo,
    topProductos: agregarTopProductos(itemsRes),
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

/** Conteo de pedidos por estado, pendientes por validar y enviados. `null` si una vuelta falla (B7-bis T1, 5a). */
export async function reportePedidos(): Promise<ReportePedidos | null> {
  const supabase = await createClient();

  const filas = await leerTodas<PedidoEstadoRow & { id: string }>("id", (despues) => {
    const q = supabase.from("pedidos").select("id, estado");
    return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
  });

  if (!filas) return null;
  const pedidosPorEstado = estadosPedidoVacio();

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

/** Total de clientes y cuántos tienen al menos un pedido. `null` si una vuelta falla (B7-bis T1, 5a). */
export async function reporteClientes(): Promise<ReporteClientes | null> {
  const supabase = await createClient();

  const [clientesRes, pedidosRes] = await Promise.all([
    leerTodas<{ id: string }>("id", (despues) => {
      const q = supabase.from("clientes").select("id");
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
    leerTodas<{ id: string; cliente_id: string | null }>("id", (despues) => {
      const q = supabase.from("pedidos").select("id, cliente_id").not("cliente_id", "is", null);
      return (despues === null ? q : q.gt("id", despues)).order("id").limit(PAGINA_REPORTES);
    }),
  ]);

  if (!clientesRes || !pedidosRes) return null;
  const clientes = clientesRes;
  const pedidos = pedidosRes;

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
    .order("id", { ascending: false }) // B7-ter T2 ([35]): desempate entre páginas, como listarPedidos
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

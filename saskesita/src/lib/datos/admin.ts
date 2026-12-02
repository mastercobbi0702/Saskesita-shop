import { createClient } from "@/lib/supabase/server";
import { paginaSegura } from "@/lib/datos/paginacion";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";
import type {
  EstadoPedido,
  EstadoProducto,
  MetodoPago,
  EstadoPago,
  ConceptoPago,
  DireccionSnapshot,
} from "@/types/database";

/**
 * Capa de acceso a datos del panel de administración (lado servidor).
 *
 * El admin autenticado lee TODO gracias a las políticas RLS `*_admin_all`
 * (basadas en `es_admin()`), por lo que aquí basta con el cliente normal de
 * servidor (anon key + sesión). Solo lecturas; las escrituras viven en
 * `acciones-admin.ts`.
 */

// Umbral de stock que se considera "bajo" en el inventario.
// Re-exportado desde la constante compartida para que los consumidores que ya
// lo importan desde este módulo (páginas del panel) sigan funcionando.
export { UMBRAL_STOCK_BAJO };

// ---------------------------------------------------------------------------
// Tipos de los embeds que devuelve Supabase (relaciones anidadas).
// ---------------------------------------------------------------------------

interface PedidoItemEmbed {
  id: string;
  producto_nombre: string;
  variante_desc: string | null;
  precio_unitario: number;
  cantidad: number;
  es_preventa: boolean;
  anticipo_monto: number;
  saldo_monto: number;
  llegada_prometida: string | null;
  llegada_registrada_en: string | null;
  cancelado_en: string | null;
  cancelacion_causa: string | null;
  piezas_apartadas: number;
}

interface PagoEmbed {
  id: string;
  tipo: MetodoPago;
  monto: number;
  estado: EstadoPago;
  concepto: ConceptoPago;
  referencia_externa: string | null;
  mp_payment_id: string | null;
  creado_en: string;
  vence_en: string | null;
  cerrado_en: string | null;
  monto_recibido: number | null;
}

/** Pedido con sus renglones y pagos embebidos (para listados y detalle). */
export interface PedidoConRelaciones {
  id: string;
  numero: string;
  cliente_id: string | null;
  es_invitado: boolean;
  email: string;
  telefono: string | null;
  estado: EstadoPedido;
  subtotal: number;
  envio_costo: number;
  total: number;
  metodo_pago: MetodoPago | null;
  paqueteria: string | null;
  guia_tracking: string | null;
  direccion_envio: DireccionSnapshot | null;
  /** Marca de tiempo en que el admin declaró la preventa lista para liquidar (0014). */
  preventa_lista_en: string | null;
  cancelado_origen: string | null;
  cancelado_en: string | null;
  motivo_cancelacion: string | null;
  credito_devuelto: boolean;
  entregado_en: string | null;
  existencia_lista_envio_en: string | null;
  existencia_enviada_en: string | null;
  guia_existencia: string | null;
  /** D12: campo calculado `reembolso_por` (3b); con "mercadopago" el reembolso no pide CLABE. */
  reembolso_por?: "transferencia" | "mercadopago";
  creado_en: string;
  pedido_items: PedidoItemEmbed[];
  pagos: PagoEmbed[];
}

// ---------------------------------------------------------------------------
// Métricas del dashboard
// ---------------------------------------------------------------------------

export interface MetricasDashboard {
  /** Conteo de pedidos por estado. */
  pedidosPorEstado: Record<EstadoPedido, number>;
  /** Total de pedidos. */
  totalPedidos: number;
  /** Productos en estado `activo`. */
  productosActivos: number;
  /** Variantes con stock bajo (≤ umbral). */
  stockBajo: number;
  /** Suma de piezas en inventario. */
  piezasTotales: number;
}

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

/** Métricas agregadas para las tarjetas del dashboard. */
export async function metricasDashboard(): Promise<MetricasDashboard> {
  const supabase = await createClient();

  const [pedidosRes, productosRes, inventarioRes] = await Promise.all([
    supabase.from("pedidos").select("estado"),
    supabase.from("productos").select("estado"),
    supabase.from("inventario").select("stock_actual"),
  ]);

  const pedidosPorEstado = estadosPedidoVacio();

  for (const fila of (pedidosRes.data ?? []) as { estado: EstadoPedido }[]) {
    pedidosPorEstado[fila.estado] = (pedidosPorEstado[fila.estado] ?? 0) + 1;
  }

  const productos = (productosRes.data ?? []) as { estado: EstadoProducto }[];
  const productosActivos = productos.filter(
    (p) => p.estado === "activo",
  ).length;

  const inventario = (inventarioRes.data ?? []) as { stock_actual: number }[];
  const stockBajo = inventario.filter(
    (i) => i.stock_actual <= UMBRAL_STOCK_BAJO,
  ).length;
  const piezasTotales = inventario.reduce((s, i) => s + i.stock_actual, 0);

  const totalPedidos = (pedidosRes.data ?? []).length;

  return {
    pedidosPorEstado,
    totalPedidos,
    productosActivos,
    stockBajo,
    piezasTotales,
  };
}

/** Inicializa el mapa de conteo por estado con todos los estados en 0. */
function estadosPedidoVacio(): Record<EstadoPedido, number> {
  return ESTADOS_PEDIDO.reduce(
    (acc, e) => {
      acc[e] = 0;
      return acc;
    },
    {} as Record<EstadoPedido, number>,
  );
}

// ---------------------------------------------------------------------------
// Pedidos
// ---------------------------------------------------------------------------

const SELECT_PEDIDO =
  "id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio, preventa_lista_en, creado_en, " +
  "cancelado_origen, cancelado_en, motivo_cancelacion, credito_devuelto, entregado_en, existencia_lista_envio_en, existencia_enviada_en, guia_existencia, reembolso_por, " +
  "pedido_items(id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto, llegada_prometida, llegada_registrada_en, cancelado_en, cancelacion_causa, piezas_apartadas), " +
  "pagos(id, tipo, monto, estado, concepto, referencia_externa, mp_payment_id, creado_en, vence_en, cerrado_en, monto_recibido)";

/**
 * Lista de pedidos (más recientes primero), opcionalmente filtrada por estado.
 * Paginada vía `pagina` (0-indexada) y `porPagina`. Devuelve las filas de la
 * página y el total de coincidencias (count exact) para la paginación.
 */
export async function listarPedidos(
  filtroEstado?: EstadoPedido,
  pagina = 0,
  porPagina = 25,
): Promise<{ filas: PedidoConRelaciones[]; total: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;

  let consulta = supabase
    .from("pedidos")
    .select(SELECT_PEDIDO, { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);

  if (filtroEstado) {
    consulta = consulta.eq("estado", filtroEstado);
  }

  const { data, error, count } = await consulta;
  if (error || !data) return { filas: [], total: 0 };

  return {
    filas: data as unknown as PedidoConRelaciones[],
    total: count ?? 0,
  };
}

/** Detalle de un pedido por id, con renglones y pagos. `null` si no existe. */
export async function obtenerPedido(
  id: string,
): Promise<PedidoConRelaciones | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("pedidos")
    .select(SELECT_PEDIDO)
    .eq("id", id)
    .maybeSingle();

  // Un error de lectura no es «no existe»: que lo muestre la página de error, no un 404.
  // Un id mal escrito en la URL (uuid inválido, 22P02) tampoco existe.
  if (error?.code === "22P02") return null;
  if (error) throw new Error(`obtenerPedido: ${error.message}`);
  if (!data) return null;

  return data as unknown as PedidoConRelaciones;
}

// ---------------------------------------------------------------------------
// Inventario
// ---------------------------------------------------------------------------

/** Fila de inventario: una variante con su producto y stock actual. */
export interface FilaInventario {
  varianteId: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  activo: boolean;
  productoNombre: string;
  precio: number;
  esPreventa: boolean;
  stockActual: number;
}

interface VarianteInventarioRow {
  id: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precio_override: number | null;
  activo: boolean;
  productos: {
    nombre: string;
    precio_base: number;
    estado: EstadoProducto;
    es_preventa: boolean;
  } | null;
  inventario: { stock_actual: number } | null;
}

/**
 * Lista de variantes con su stock para el ajuste rápido del inventario.
 * Paginada vía `pagina` (0-indexada) y `porPagina`. Devuelve las filas de la
 * página y el total de variantes (count exact) para la paginación.
 */
export async function listarInventario(
  pagina = 0,
  porPagina = 25,
): Promise<{ filas: FilaInventario[]; total: number; bajosTotal: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;

  const { data, error, count } = await supabase
    .from("variantes")
    .select(
      "id, talla, color, sku, precio_override, activo, productos(nombre, precio_base, estado, es_preventa), inventario(stock_actual)",
      { count: "exact" },
    )
    .order("creado_en", { ascending: true })
    .range(desde, hasta);

  if (error || !data) return { filas: [], total: 0, bajosTotal: 0 };

  const filas = (data as unknown as VarianteInventarioRow[]).map((v) => ({
    varianteId: v.id,
    talla: v.talla,
    color: v.color,
    sku: v.sku,
    activo: v.activo,
    productoNombre: v.productos?.nombre ?? "Producto",
    precio: v.precio_override ?? v.productos?.precio_base ?? 0,
    esPreventa: v.productos?.es_preventa ?? false,
    stockActual: v.inventario?.stock_actual ?? 0,
  }));

  // Conteo GLOBAL de variantes con stock bajo (no solo las de esta página), para
  // que el aviso del panel refleje el estado real de TODO el inventario.
  const { count: bajosTotal } = await supabase
    .from("inventario")
    .select("variante_id", { count: "exact", head: true })
    .lte("stock_actual", UMBRAL_STOCK_BAJO);

  return { filas, total: count ?? 0, bajosTotal: bajosTotal ?? 0 };
}

// ---------------------------------------------------------------------------
// Productos (catálogo)
// ---------------------------------------------------------------------------

/** Fila del catálogo para el listado de productos del panel. */
export interface FilaProducto {
  id: string;
  nombre: string;
  categoria: string | null;
  precio: number;
  estado: EstadoProducto;
  esPreventa: boolean;
  numVariantes: number;
}

interface ProductoAdminRow {
  id: string;
  nombre: string;
  precio_base: number;
  estado: EstadoProducto;
  es_preventa: boolean;
  categorias: { nombre: string } | null;
  variantes: { id: string }[] | null;
}

/**
 * Lista del catálogo (más recientes primero) con categoría y nº de variantes.
 * Paginada vía `pagina` (0-indexada) y `porPagina`. Devuelve las filas de la
 * página y el total de productos (count exact) para la paginación.
 */
export async function listarProductosAdmin(
  pagina = 0,
  porPagina = 25,
): Promise<{ filas: FilaProducto[]; total: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;

  const { data, error, count } = await supabase
    .from("productos")
    .select("*, categorias(nombre), variantes(id)", { count: "exact" })
    .order("creado_en", { ascending: false })
    .range(desde, hasta);

  if (error || !data) return { filas: [], total: 0 };

  const filas = (data as unknown as ProductoAdminRow[]).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    categoria: p.categorias?.nombre ?? null,
    precio: p.precio_base,
    estado: p.estado,
    esPreventa: p.es_preventa,
    numVariantes: p.variantes?.length ?? 0,
  }));

  return { filas, total: count ?? 0 };
}

// ---------------------------------------------------------------------------
// Demanda de «Avísame» (fase 4; del PR #68)
// ---------------------------------------------------------------------------

/** Una variante o preventa con gente apuntada en «Avísame». */
export interface DemandaAvisame {
  tipo: string;
  objetivoId: string;
  producto: string;
  varianteDesc: string | null;
  disponible: number;
  enEspera: number;
  sinAvisar: number;
}

/**
 * Cuánta gente espera cada cosa que no se puede comprar, para decidir qué
 * reabastecer. La RPC revisa el rol (administradora o almacén).
 */
export async function listarDemandaAvisame(): Promise<DemandaAvisame[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("demanda_avisame");
  if (error || !data) return [];
  return data.map((d) => ({
    tipo: d.tipo,
    objetivoId: d.objetivo_id,
    producto: d.producto,
    varianteDesc: d.variante_desc,
    disponible: d.disponible ?? 0,
    enEspera: Number(d.en_espera ?? 0),
    sinAvisar: Number(d.sin_avisar ?? 0),
  }));
}

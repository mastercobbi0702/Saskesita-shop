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
  /** B5 T8: por qué se cerró (preventa_vencida, mixto_vencido…), para «Dar plazo nuevo y avisarle». */
  cerrado_motivo: string | null;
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
  /** B4 T9: con `saldo_aplicado`, para la base de la bonificación (espejo de `_bolsa`). */
  descuento: number;
  saldo_aplicado: number;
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
  /** B4 T10 (C/H8; D12): cuándo recibió la clienta lo de existencia de un mixto atrasado. */
  existencia_entregada_en: string | null;
  /** B4 T2 (D11): cancelado con el paquete en camino; falta registrar si volvió («Paquete por volver»). */
  regreso_pendiente_desde: string | null;
  /** D12: campo calculado `reembolso_por` (3b); con "mercadopago" el reembolso no pide CLABE. */
  reembolso_por?: "transferencia" | "mercadopago";
  creado_en: string;
  pedido_items: PedidoItemEmbed[];
  pagos: PagoEmbed[];
}

// ---------------------------------------------------------------------------
// Pedidos
// ---------------------------------------------------------------------------

const SELECT_PEDIDO =
  "id, numero, cliente_id, es_invitado, email, telefono, estado, subtotal, descuento, saldo_aplicado, envio_costo, total, metodo_pago, paqueteria, guia_tracking, direccion_envio, preventa_lista_en, creado_en, " +
  "cancelado_origen, cancelado_en, motivo_cancelacion, credito_devuelto, entregado_en, existencia_lista_envio_en, existencia_enviada_en, existencia_entregada_en, guia_existencia, regreso_pendiente_desde, reembolso_por, " +
  "pedido_items(id, producto_nombre, variante_desc, precio_unitario, cantidad, es_preventa, anticipo_monto, saldo_monto, llegada_prometida, llegada_registrada_en, cancelado_en, cancelacion_causa, piezas_apartadas), " +
  "pagos(id, tipo, monto, estado, concepto, referencia_externa, mp_payment_id, creado_en, vence_en, cerrado_en, cerrado_motivo, monto_recibido)";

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

  // El id desempata: con la misma fecha (los pedidos de la semilla nacen en el mismo instante) el
  // orden cambiaba de una consulta a otra y un pedido podía repetirse o faltar entre páginas.
  let consulta = supabase
    .from("pedidos")
    .select(SELECT_PEDIDO, { count: "exact" })
    .order("creado_en", { ascending: false })
    .order("id", { ascending: false })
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

/** Un movimiento de la bitácora de inventario (`movimientos_inventario`). */
export interface MovimientoInventario {
  id: string;
  delta: number;
  motivo: string;
  nota: string | null;
  creadoEn: string;
  /** Nombre de quien lo hizo; null si fue automático (cobro, cancelación…). */
  quien: string | null;
}

/** Fila de inventario: una variante con su producto, su stock y sus últimos movimientos. */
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
  /** Piezas apartadas en pedidos abiertos: el ajuste no puede dejar menos (0048). */
  stockReservado: number;
  /** Los últimos `ULTIMOS_MOVIMIENTOS`, del más nuevo al más viejo. */
  movimientos: MovimientoInventario[];
}

/** Cuántos movimientos recientes se muestran por variante en el inventario. */
export const ULTIMOS_MOVIMIENTOS = 5;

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
  inventario: { stock_actual: number; stock_reservado: number } | null;
  movimientos_inventario:
    | {
        id: string;
        delta: number;
        motivo: string;
        nota: string | null;
        creado_en: string;
        usuarios_admin: { nombre: string } | null;
      }[]
    | null;
}

/**
 * Texto de búsqueda listo para un filtro `ilike` entre comillas de PostgREST:
 * sin comillas, diagonales inversas ni comodines (`%`, `*`), y de 60 como máximo.
 */
function terminoInventario(q: string | null | undefined): string {
  return (q ?? "").replace(/["\\%*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

/**
 * Lista de variantes con su stock para el ajuste rápido del inventario.
 * Paginada vía `pagina` (0-indexada) y `porPagina`; `q` filtra por nombre del
 * producto o SKU. Devuelve las filas de la página y el total (count exact)
 * para la paginación. Los movimientos se leen con la sesión del personal (RLS
 * `movimientos_inventario_admin_all`).
 */
export async function listarInventario(
  pagina = 0,
  porPagina = 25,
  q?: string,
): Promise<{ filas: FilaInventario[]; total: number; bajosTotal: number }> {
  const supabase = await createClient();

  const desde = paginaSegura(pagina) * porPagina;
  const hasta = desde + porPagina - 1;

  let consulta = supabase
    .from("variantes")
    .select(
      "id, talla, color, sku, precio_override, activo, productos(nombre, precio_base, estado, es_preventa), inventario(stock_actual, stock_reservado), movimientos_inventario(id, delta, motivo, nota, creado_en, usuarios_admin(nombre))",
      { count: "exact" },
    )
    .order("creado_en", { ascending: true })
    // B7-ter T2 ([35]): el id desempata (las variantes de la semilla comparten creado_en).
    .order("id", { ascending: true })
    .order("creado_en", { referencedTable: "movimientos_inventario", ascending: false })
    .limit(ULTIMOS_MOVIMIENTOS, { referencedTable: "movimientos_inventario" });

  const termino = terminoInventario(q);
  if (termino) {
    // Por nombre del producto o por SKU: primero los productos que coinciden.
    const { data: productos } = await supabase
      .from("productos")
      .select("id")
      .ilike("nombre", `%${termino}%`)
      .limit(200);
    const ids = (productos ?? []).map((p) => p.id);
    const filtros = [`sku.ilike."%${termino}%"`];
    if (ids.length > 0) filtros.push(`producto_id.in.(${ids.join(",")})`);
    consulta = consulta.or(filtros.join(","));
  }

  const { data, error, count } = await consulta.range(desde, hasta);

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
    stockReservado: v.inventario?.stock_reservado ?? 0,
    movimientos: (v.movimientos_inventario ?? []).map((m) => ({
      id: m.id,
      delta: m.delta,
      motivo: m.motivo,
      nota: m.nota,
      creadoEn: m.creado_en,
      quien: m.usuarios_admin?.nombre ?? null,
    })),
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
    // B7-ter T2 ([35]): el id desempata (los productos de la semilla comparten creado_en).
    .order("id", { ascending: false })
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

// ---------------------------------------------------------------------------
// Paquetes por volver (B4 T2, D11)
// ---------------------------------------------------------------------------

/** Un pedido cancelado con el paquete en camino cuyo regreso falta registrar. */
export interface PaquetePorVolverFila {
  pedidoId: string;
  numero: string;
  canceladoEn: string | null;
  desde: string;
  guia: string | null;
  /** Lo que «Ya volvió» devolvería al inventario. */
  piezas: number;
}

/**
 * Los paquetes por volver, del más viejo al más nuevo. La RPC revisa el rol
 * (administradora, auxiliar o almacén); con error, la lista queda vacía.
 */
export async function listarPaquetesPorVolver(): Promise<PaquetePorVolverFila[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("paquetes_por_volver");
  if (error || !data) return [];
  return data.map((p) => ({
    pedidoId: p.pedido_id,
    numero: p.numero,
    canceladoEn: p.cancelado_en ?? null,
    desde: p.regreso_pendiente_desde,
    guia: p.guia ?? null,
    piezas: Number(p.piezas ?? 0),
  }));
}

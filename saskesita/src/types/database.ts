// ============================================================================
// Saskesita · Tipos de la base de datos (escritos a mano)
// ----------------------------------------------------------------------------
// Reflejan el esquema de supabase/migrations/0001_schema.sql.
// Los enums de Postgres se modelan como "union types" de cadenas.
// Cada tabla tiene un type *Row con sus columnas.
// Mantener sincronizado con las migraciones SQL.
// ============================================================================

import type { Tables } from "@/types/supabase";

// ----------------------------------------------------------------------------
// ENUMS (deben coincidir con los enums de Postgres)
// ----------------------------------------------------------------------------

/** Estado de publicación de un producto. */
export type EstadoProducto = "borrador" | "activo" | "inactivo";

/** Motivo de un movimiento de inventario. */
export type MotivoMovimiento =
  | "venta_web"
  | "venta_bazar"
  | "reabasto"
  | "merma"
  | "ajuste";

/** Estado del ciclo de vida de un pedido. */
export type EstadoPedido =
  | "pendiente_pago"
  | "por_validar"
  | "pagado"
  | "preventa_anticipo"
  | "en_preparacion"
  | "enviado"
  | "en_reparto"
  | "entregado"
  | "cancelado";

/** Método de pago de un pedido / pago. */
export type MetodoPago =
  | "mercadopago"
  | "spei_auto"
  | "transferencia_manual"
  | "contra_entrega";

/** Paqueterías disponibles para el envío. */
export type Paqueteria = "estafeta" | "fedex" | "correos";

/** Estado de un pago individual. */
export type EstadoPago = "pendiente" | "aprobado" | "rechazado";

/**
 * Concepto de un pago: distingue el saldo de preventa del pago normal (0014) y,
 * desde la 0036, el envío extra de lo de existencia de un carrito mixto (A.1.1).
 */
export type ConceptoPago = "completo" | "anticipo" | "saldo" | "envio_extra";

/** Origen de un saldo a favor. */
export type OrigenSaldo = "anticipo_no_liquidado" | "otro";

/** Estado de un saldo a favor. */
export type EstadoSaldo = "disponible" | "usado" | "expirado";

/** Rol de un usuario del panel administrativo (RBAC). */
export type Rol = "administradora" | "auxiliar" | "almacen";

/**
 * Porcentaje de anticipo de una preventa: un entero de 1 a 100 desde la 0036
 * (`chk_anticipo_pct`). La alternativa es `anticipo_minimo_monto` (monto por pieza).
 */
export type AnticipoPct = number;

// ----------------------------------------------------------------------------
// FILAS (Row) por tabla
// ----------------------------------------------------------------------------

/** Una fila de la ficha técnica flexible de un producto (medidas, materiales,
 *  ingredientes, etc.). Se guarda como arreglo en `productos.atributos` (jsonb). */
export interface AtributoFicha {
  etiqueta: string;
  valor: string;
}

/** Categoría del catálogo. */
export interface CategoriaRow {
  id: string;
  nombre: string;
  slug: string;
  orden: number;
  /** Emoji/ícono mostrado en el catálogo (null = usa el emoji por defecto). */
  icono: string | null;
  /** Si es false, la categoría se oculta del catálogo público. */
  activo: boolean;
  creado_en: string; // timestamptz ISO
}

/** Producto del catálogo. */
export interface ProductoRow {
  id: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  /** Marca del producto (texto libre), mostrada en catálogo y ficha. */
  marca: string | null;
  /** Ficha técnica flexible: medidas/materiales (ropa), ingredientes (alimentos), etc. */
  atributos: AtributoFicha[];
  categoria_id: string | null;
  precio_base: number;
  estado: EstadoProducto;
  /** URLs públicas de las imágenes; la 1ª es la principal. NOT NULL, default '{}' (0009). */
  imagenes: string[];
  es_preventa: boolean;
  anticipo_pct: AnticipoPct | null;
  fecha_estimada_llegada: string | null; // date ISO (YYYY-MM-DD)
  creado_en: string;
}

/** Variante (talla/color) de un producto. */
export interface VarianteRow {
  id: string;
  producto_id: string;
  talla: string | null;
  color: string | null;
  sku: string | null;
  precio_override: number | null;
  activo: boolean;
  creado_en: string;
}

/** Inventario 1:1 con la variante (fuente única de stock). */
export interface InventarioRow {
  variante_id: string;
  stock_actual: number;
  /**
   * Unidades comprometidas por pedidos sin pagar (reserva temporal). El stock
   * DISPONIBLE para vender = stock_actual - stock_reservado. El panel admin
   * muestra `stock_actual` real; la tienda pública muestra el disponible.
   */
  stock_reservado: number;
  actualizado_en: string;
}

/** Auditoría de cambios de stock. */
export interface MovimientoInventarioRow {
  id: string;
  variante_id: string;
  delta: number;
  motivo: MotivoMovimiento;
  usuario_admin_id: string | null;
  pedido_id: string | null;
  nota: string | null;
  creado_en: string;
}

/** Cliente registrado, vinculado a auth.users. */
export interface ClienteRow {
  id: string;
  auth_user_id: string | null;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  proveedor_login: string | null;
  creado_en: string;
}

/** Dirección de envío de un cliente. */
export interface DireccionRow {
  id: string;
  cliente_id: string;
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string;
  cp: string;
  telefono: string | null;
  es_principal: boolean;
  creado_en: string;
}

/** Snapshot de dirección guardado en el pedido (jsonb). */
export interface DireccionSnapshot {
  nombre_destinatario: string;
  calle: string;
  ciudad: string;
  estado: string;
  cp: string;
  telefono?: string | null;
  /** Punto de entrega personal en Acapulco (T&C E); solo contra entrega. */
  punto_entrega?: string | null;
}

/** Pedido. */
export interface PedidoRow {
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
  paqueteria: Paqueteria | null;
  guia_tracking: string | null;
  direccion_envio: DireccionSnapshot | null;
  /** Marca de tiempo en que el admin declaró la preventa lista para liquidar (0014). */
  preventa_lista_en: string | null;
  creado_en: string;
}

/**
 * Renglón de un pedido (con snapshots): sale de los tipos generados. Es un `Pick` porque las
 * consultas de la tienda no traen las columnas de la preventa; `cancelado_en` es opcional
 * (renglón cancelado por separado, 0036: ya no está activo).
 */
export type PedidoItemRow = Pick<
  Tables<"pedido_items">,
  | "id"
  | "pedido_id"
  | "variante_id"
  | "producto_nombre"
  | "variante_desc"
  | "precio_unitario"
  | "cantidad"
  | "es_preventa"
  | "anticipo_monto"
  | "saldo_monto"
> &
  Partial<Pick<Tables<"pedido_items">, "cancelado_en">>;

/** Pago asociado a un pedido. */
export interface PagoRow {
  id: string;
  pedido_id: string;
  tipo: MetodoPago;
  monto: number;
  estado: EstadoPago;
  /** completo | anticipo | saldo. El pago de liquidación de preventa usa 'saldo' (0014). */
  concepto: ConceptoPago;
  referencia_externa: string | null;
  mp_payment_id: string | null;
  creado_en: string;
}

/** Comprobante de transferencia manual (archivo en Storage). */
export interface ComprobanteRow {
  id: string;
  pago_id: string;
  archivo_url: string;
  subido_en: string;
}

/** Crédito a favor del cliente (no reembolsable en efectivo). */
export interface SaldoAFavorRow {
  id: string;
  cliente_id: string;
  monto: number;
  origen: OrigenSaldo;
  estado: EstadoSaldo;
  pedido_origen_id: string | null;
  expira_en: string | null;
  creado_en: string;
}

/** Usuario del panel administrativo (RBAC). */
export interface UsuarioAdminRow {
  id: string;
  auth_user_id: string | null;
  nombre: string;
  email: string;
  rol: Rol;
  activo: boolean;
  creado_en: string;
}

/** Configuración clave/valor (tarifas, umbrales, CLABE, textos legales). */
export interface ConfiguracionRow {
  clave: string;
  valor: unknown; // jsonb; afinar por clave en el código que lo consume
}

// ----------------------------------------------------------------------------
// TABLAS PREPARADAS, INACTIVAS EN EL MVP
// ----------------------------------------------------------------------------

/** preparada, inactiva en MVP. */
export interface PromocionRow {
  id: string;
  nombre: string;
  activa: boolean;
  inicio: string | null;
  fin: string | null;
  config: unknown | null;
  creado_en: string;
}

/** preparada, inactiva en MVP. */
export interface CuponRow {
  id: string;
  codigo: string;
  tipo: string | null;
  valor: number | null;
  activo: boolean;
  usos_maximos: number | null;
  usos_actuales: number;
  expira_en: string | null;
  creado_en: string;
}

/** preparada, inactiva en MVP. */
export interface ReglaDescuentoRow {
  id: string;
  nombre: string;
  config: unknown | null;
  activa: boolean;
  creado_en: string;
}

/** preparada, inactiva en MVP. */
export interface CuentaPuntosRow {
  cliente_id: string;
  puntos: number;
  actualizado_en: string;
}

/** preparada, inactiva en MVP. */
export interface MovimientoPuntosRow {
  id: string;
  cliente_id: string;
  delta: number;
  motivo: string | null;
  pedido_id: string | null;
  creado_en: string;
}

/** preparada, inactiva en MVP. */
export interface MembresiaRow {
  id: string;
  cliente_id: string;
  nivel: string | null;
  inicio: string | null;
  fin: string | null;
  activa: boolean;
  creado_en: string;
}

// ----------------------------------------------------------------------------
// Mapa de tablas (útil para tipar clientes genéricos de Supabase)
// ----------------------------------------------------------------------------

export interface Tablas {
  categorias: CategoriaRow;
  productos: ProductoRow;
  variantes: VarianteRow;
  inventario: InventarioRow;
  movimientos_inventario: MovimientoInventarioRow;
  clientes: ClienteRow;
  direcciones: DireccionRow;
  pedidos: PedidoRow;
  pedido_items: PedidoItemRow;
  pagos: PagoRow;
  comprobantes: ComprobanteRow;
  saldos_a_favor: SaldoAFavorRow;
  usuarios_admin: UsuarioAdminRow;
  configuracion: ConfiguracionRow;
  // Preparadas, inactivas en MVP:
  promociones: PromocionRow;
  cupones: CuponRow;
  reglas_descuento: ReglaDescuentoRow;
  cuenta_puntos: CuentaPuntosRow;
  movimientos_puntos: MovimientoPuntosRow;
  membresias: MembresiaRow;
}

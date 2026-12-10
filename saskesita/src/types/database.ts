// ============================================================================
// Saskesita · Tipos de la base de datos (escritos a mano)
// ----------------------------------------------------------------------------
// Solo quedan los enums de Postgres (como "union types" de cadenas) y los pocos
// tipos de fila que todavía importa el código: CategoriaRow y AtributoFicha
// (catálogo y panel de productos), DireccionSnapshot (panel), los de
// src/lib/datos/cuenta.ts y UsuarioAdminRow (src/lib/auth/roles.ts).
// NO agregues aquí *Row nuevos: para tablas nuevas usa Tables<"…"> de
// @/types/supabase (tipos generados). Si cambias un enum en una migración,
// cámbialo también aquí.
// ============================================================================

import type { Tables } from "@/types/supabase";

// ----------------------------------------------------------------------------
// ENUMS (deben coincidir con los enums de Postgres)
// ----------------------------------------------------------------------------

/** Estado de publicación de un producto. */
export type EstadoProducto = "borrador" | "activo" | "inactivo";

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

/** Movimiento de puntos de un cliente (lo lee src/lib/datos/cuenta.ts). */
export interface MovimientoPuntosRow {
  id: string;
  cliente_id: string;
  delta: number;
  motivo: string | null;
  pedido_id: string | null;
  creado_en: string;
}

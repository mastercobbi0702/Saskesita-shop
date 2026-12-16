/**
 * Un artículo dentro del carrito (estado del lado del cliente).
 * Se guarda en localStorage; los importes se RE-VALIDAN en el servidor
 * al crear el pedido (nunca se confía en estos precios para cobrar).
 */
export interface ArticuloCarrito {
  /** Id de la variante concreta (talla/color) elegida. Clave única en el carrito. */
  varianteId: string;
  /** Slug del producto (para enlazar a su ficha). */
  slug: string;
  nombre: string;
  categoria: string;
  /** Foto principal del producto (Sección 3 §6); null si no tiene. */
  imagen?: string | null;
  /** @deprecated Carritos guardados antes de la fase 4: ya no se pinta. */
  emoji?: string;
  /** Descripción de la variante, ej. "M · Rojo" (o null si el producto no tiene). */
  varianteDesc: string | null;
  /** Precio unitario mostrado (informativo; el cobro se calcula en el servidor). */
  precio: number;
  esPreventa: boolean;
  /** % de anticipo si es preventa (1–100). Excluye `anticipoMinimoMonto`. */
  anticipoPct: number | null;
  /**
   * Anticipo mínimo por pieza en pesos (0036, §9.1). Opcional: los carritos
   * guardados antes de la fase 3 no lo traen y se comportan como antes.
   */
  anticipoMinimoMonto?: number | null;
  /** Fecha estimada de llegada de la preventa (YYYY-MM-DD), para la entrega estimada. */
  fechaEstimada?: string | null;
  /** Detalles del empaque de la variante (A.5, RL-13), visibles en el carrito. */
  detallesEmpaque?: string | null;
  cantidad: number;
  /** Tope de unidades: stock real para productos normales; alto para preventa. */
  stockMax: number;
}

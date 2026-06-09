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
  /** Emoji marcador mientras no hay foto real. */
  emoji: string;
  /** Descripción de la variante, ej. "M · Rojo" (o null si el producto no tiene). */
  varianteDesc: string | null;
  /** Precio unitario mostrado (informativo; el cobro se calcula en el servidor). */
  precio: number;
  esPreventa: boolean;
  /** % de anticipo si es preventa (30/50/100). */
  anticipoPct: number | null;
  cantidad: number;
  /** Tope de unidades: stock real para productos normales; alto para preventa. */
  stockMax: number;
}

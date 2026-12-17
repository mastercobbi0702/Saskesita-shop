import { TOPE_CANTIDAD_PREVENTA } from "@/lib/constantes";
import { mesAnio } from "@/lib/checkout/entrega";
import { pesos } from "@/lib/formato";
import type { ArticuloCarrito } from "./tipos";

/**
 * B2 T7 · A/H1 (T&C 3.2): el carrito se pone al día solo. Lo guardado en
 * localStorage puede ser de hace días; `aplicarRefresco` lo compara con lo que
 * hoy dice la BD (`leerVariantesFrescas`) y avisa de cada cambio que la clienta
 * tiene que saber antes de pagar. `crear_pedido` sigue siendo la red: si algo
 * cambia después, responde PRECIO_CAMBIO, SIN_STOCK, etc. y no crea el pedido.
 * Puro: sin React ni Supabase.
 */
export interface VarianteFresca {
  varianteId: string;
  /** false: producto o variante inactivos, o la variante ya no existe. */
  disponible: boolean;
  /** precio_override ?? precio_base. */
  precio: number;
  /** Piezas a la venta: stock_actual − stock_reservado, nunca negativo. */
  stock: number;
  esPreventa: boolean;
  anticipoPct: number | null;
  anticipoMinimoMonto: number | null;
  fechaEstimada: string | null;
}

export interface Refresco {
  articulos: ArticuloCarrito[];
  avisos: string[];
}

const centavos = (n: number | null | undefined) => (n == null ? null : Math.round(Number(n) * 100));

/** Cómo se nombra la pieza en el aviso: con su variante, para distinguir talla S de talla M. */
const nombreDe = (a: ArticuloCarrito) => (a.varianteDesc ? `${a.nombre} (${a.varianteDesc})` : a.nombre);

/**
 * Pone el carrito al día. Sin cambios devuelve el MISMO arreglo (y cero avisos)
 * para que el contexto no vuelva a renderizar.
 */
export function aplicarRefresco(articulos: ArticuloCarrito[], frescos: VarianteFresca[]): Refresco {
  const porId = new Map(frescos.map((f) => [f.varianteId, f]));
  const avisos: string[] = [];
  let cambio = false;
  const siguiente: ArticuloCarrito[] = [];

  for (const a of articulos) {
    const f = porId.get(a.varianteId);
    const nombre = nombreDe(a);
    if (!f || !f.disponible) {
      avisos.push(`${nombre} ya no está disponible y la quitamos de tu carrito.`);
      cambio = true;
      continue;
    }
    if (!f.esPreventa && f.stock <= 0) {
      avisos.push(`${nombre} se agotó y la quitamos de tu carrito.`);
      cambio = true;
      continue;
    }

    const nuevo: ArticuloCarrito = {
      ...a,
      precio: f.precio,
      esPreventa: f.esPreventa,
      anticipoPct: f.anticipoPct,
      anticipoMinimoMonto: f.anticipoMinimoMonto,
      fechaEstimada: f.fechaEstimada,
      // inv:compra/F1/4: el tope de «+» es el stock de hoy (o el de preventa).
      stockMax: f.esPreventa ? TOPE_CANTIDAD_PREVENTA : f.stock,
    };

    const precioCambio = centavos(a.precio) !== centavos(f.precio);
    if (precioCambio) {
      avisos.push(`El precio de ${nombre} cambió de ${pesos(a.precio)} a ${pesos(f.precio)}.`);
    } else {
      nuevo.precio = a.precio;
    }
    if (
      f.esPreventa &&
      (centavos(a.anticipoPct) !== centavos(f.anticipoPct) ||
        centavos(a.anticipoMinimoMonto) !== centavos(f.anticipoMinimoMonto))
    ) {
      avisos.push(`El anticipo de ${nombre} cambió.`);
    }
    // Se avisa si cambia lo que la clienta ve (mes y año); el día se ajusta en silencio.
    if (f.esPreventa && a.fechaEstimada && f.fechaEstimada && mesAnio(a.fechaEstimada) !== mesAnio(f.fechaEstimada)) {
      avisos.push(`La fecha estimada de ${nombre} cambió a ${mesAnio(f.fechaEstimada)}.`);
    }
    if (!f.esPreventa && a.cantidad > f.stock) {
      nuevo.cantidad = f.stock;
      avisos.push(
        f.stock === 1
          ? `Solo queda 1 pieza de ${nombre}; ajustamos tu carrito.`
          : `Solo quedan ${f.stock} piezas de ${nombre}; ajustamos tu carrito.`,
      );
    } else if (nuevo.cantidad > nuevo.stockMax) {
      nuevo.cantidad = nuevo.stockMax;
    }

    const igual =
      nuevo.precio === a.precio &&
      nuevo.esPreventa === a.esPreventa &&
      nuevo.anticipoPct === (a.anticipoPct ?? null) &&
      nuevo.anticipoMinimoMonto === (a.anticipoMinimoMonto ?? null) &&
      nuevo.fechaEstimada === (a.fechaEstimada ?? null) &&
      nuevo.stockMax === a.stockMax &&
      nuevo.cantidad === a.cantidad;
    if (igual) {
      siguiente.push(a);
    } else {
      siguiente.push(nuevo);
      cambio = true;
    }
  }

  return { articulos: cambio ? siguiente : articulos, avisos };
}

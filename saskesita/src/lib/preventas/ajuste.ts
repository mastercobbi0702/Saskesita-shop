/**
 * Ajuste del carrito del checkout (spec preventas §2). Módulo mínimo, sin `Intl` ni `@/lib/fechas`:
 * /checkout casi no tiene margen en el trinquete de rendimiento. `estado.ts` lo reexporta.
 */
/** Lo que el checkout ofrece ajustar: esas variantes del carrito suman a lo más `maximo`. */
export interface AjustePreventa {
  varianteIds: string[];
  maximo: number;
}

/** Reparte `maximo` piezas entre las variantes del ajuste, en el orden del carrito; 0 = quitar. */
export function ajustarCarrito(
  articulos: { varianteId: string; cantidad: number }[],
  a: AjustePreventa,
): { varianteId: string; cantidad: number }[] {
  let resta = a.maximo;
  return articulos
    .filter((x) => a.varianteIds.includes(x.varianteId))
    .map((x) => {
      const cantidad = Math.min(x.cantidad, resta);
      resta -= cantidad;
      return { varianteId: x.varianteId, cantidad };
    });
}

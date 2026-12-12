import type { EstadoPago, EstadoPedido, MetodoPago, Paqueteria } from "@/types/database";

/**
 * Constantes y helpers de envío/estados de pedido (módulo puro, sin acceso a
 * servidor). Vive aparte de las Server Actions porque un archivo `"use server"`
 * solo puede exportar funciones async.
 */

/** Paqueterías válidas (enum `paqueteria` de Postgres). */
export const PAQUETERIAS: Paqueteria[] = ["estafeta", "fedex", "correos"];

/**
 * Matriz de logística (spec pedido confiable §1.1): los ÚNICOS cambios de
 * estado que el panel hace con un UPDATE directo; la BD los vuelve a revisar
 * (trg_pedidos_escritura_directa). Cobrar, cancelar y la preventa van por RPC.
 * Ya no existe preventa_anticipo → en_preparacion.
 */
export const TRANSICIONES: Record<EstadoPedido, EstadoPedido[]> = {
  pendiente_pago: [],
  por_validar: [],
  preventa_anticipo: [],
  pagado: ["en_preparacion", "enviado"],
  en_preparacion: ["enviado"],
  enviado: ["en_reparto", "entregado"],
  en_reparto: ["entregado"],
  entregado: [],
  cancelado: [],
};

/** Solo contra entrega: se entrega en mano sin pasar por paquetería. */
const SOLO_CONTRA_ENTREGA: Partial<Record<EstadoPedido, EstadoPedido[]>> = {
  pagado: ["entregado"],
  en_preparacion: ["entregado"],
};

/** «→ Enviado» exige paquetería y guía: no es un botón suelto (spec §8.5). */
export const ESTADOS_CON_FORMULARIO: EstadoPedido[] = ["enviado"];

/** Estados a los que se puede mover un pedido según su estado y su método de pago. */
export function estadosSiguientes(
  desde: EstadoPedido,
  metodo: MetodoPago | null = null,
): EstadoPedido[] {
  const extra = metodo === "contra_entrega" ? (SOLO_CONTRA_ENTREGA[desde] ?? []) : [];
  return [...(TRANSICIONES[desde] ?? []), ...extra];
}

/** Indica si se puede pasar de `desde` a `hacia`. */
export function transicionPermitida(
  desde: EstadoPedido,
  hacia: EstadoPedido,
  metodo: MetodoPago | null = null,
): boolean {
  return estadosSiguientes(desde, metodo).includes(hacia);
}

/**
 * Estados de "salida" del pedido: a partir de aquí se prepara/envía la
 * mercancía. Antes de entrar en ellos hay que exigir que la preventa esté
 * liquidada (sin saldo pendiente), porque después ya va en camino al cliente.
 */
const ESTADOS_DE_SALIDA: EstadoPedido[] = ["en_preparacion", "enviado"];

/** ¿El paso a este estado implica preparar/enviar mercancía? */
export function requiereSaldoLiquidado(hacia: EstadoPedido): boolean {
  return ESTADOS_DE_SALIDA.includes(hacia);
}

/**
 * ¿Se muestran «Pagado» / «Entregado y pagado»? Contra entrega con su pago
 * pendiente, también en logística (legado, T19) y el tardío de T17: cancelado
 * por plazo hace 7 días o menos y sin crédito devuelto. La RPC decide al final.
 */
export function cobroContraEntregaPendiente(
  p: {
    metodo_pago: MetodoPago | null;
    estado: EstadoPedido;
    cancelado_origen: string | null;
    cancelado_en: string | null;
    credito_devuelto: boolean;
    pagos: { estado: EstadoPago; cerrado_en: string | null }[];
  },
  ahora: number = Date.now(),
): boolean {
  if (p.metodo_pago !== "contra_entrega" || p.estado === "entregado") return false;
  if (!p.pagos.some((pg) => pg.estado === "pendiente" && !pg.cerrado_en)) return false;
  if (p.estado !== "cancelado") return true;
  return (
    p.cancelado_origen === "plazo" &&
    !!p.cancelado_en &&
    !p.credito_devuelto &&
    ahora - Date.parse(p.cancelado_en) <= 7 * 24 * 3_600_000
  );
}

/**
 * Nota del formulario de guía cuando lo de existencia salió por separado (3d n.º 8:
 * esa paquetería no tiene columna). Con T14 la guía del pedido es la de lo de
 * existencia y `pedidos.paqueteria` sigue siendo la del checkout; con la preventa ya
 * liquidada (o tras T21), lo que se captura es la guía de la preventa.
 */
export function notaGuiaExistencia(
  estado: EstadoPedido,
  guiaActual: string | null,
  guiaExistencia: string | null,
): string | null {
  if (!guiaExistencia) return null;
  if (guiaActual === guiaExistencia) {
    return "Esta guía es la de lo de existencia: confirma que la paquetería sea la que lo llevó. Si cambias el número, ya no se podrá revertir la penalización de un saldo vencido que la clienta pague a tiempo.";
  }
  if (estado === "pagado" || estado === "en_preparacion") {
    return `Lo de existencia ya salió con la guía ${guiaExistencia}; aquí captura la guía de la preventa.`;
  }
  return null;
}

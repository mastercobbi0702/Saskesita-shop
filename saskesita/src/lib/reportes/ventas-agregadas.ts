import type { EstadoPedido } from "@/types/database";

/**
 * «Ventas e ingresos» de Reportes, sumadas en memoria (B7 T6, M7; B7-bis T1, 5). Puro: sin cliente de
 * Supabase ni nada del servidor, para que también lo usen las pruebas de punta a punta (B7-ter T3,
 * FX-07/3), que comparan la pantalla con lo que suman las filas de la base. `reportes-admin.ts` lee
 * esas filas por PostgREST y lo vuelve a exportar.
 */

// Estados de pedido que cuentan como "venta" para ingresos: ya cobrados.
// Incluye los estados operativos en tránsito (`en_preparacion`, `en_reparto`):
// son pedidos YA pagados, así que el ingreso no debe oscilar según en qué punto
// del flujo logístico se encuentren.
export const ESTADOS_VENTA: EstadoPedido[] = [
  "pagado",
  "en_preparacion",
  "enviado",
  "en_reparto",
  "entregado",
];

/** Pesos a centavos enteros (numeric llega como número o como texto): las sumas cuadran al centavo. */
const centavos = (v: number | string | null | undefined) => Math.round(Number(v ?? 0) * 100);

/**
 * Métricas de ventas e ingresos (B7-bis T1, 5; FX-07/3). Las cifras cuadran entre sí:
 * total vendido = productos + envío − reclamaciones. «Productos» es lo mismo que suman el top y
 * «Ventas por mes»: los renglones vivos con el cupón ya descontado. «Devuelto» es una cifra aparte
 * que NO se suma al total (revisión de T1): cuenta lo devuelto de cualquier pedido, también el
 * anticipo de una preventa que nunca se liquidó o el pago de un pedido que se canceló en
 * por_validar, que nunca fueron venta. Antes el total era neto + devuelto y cancelar un pedido sin
 * venta lo subía. Lo que el total no es: «lo que se quedó la tienda»; no resta lo que la tienda paga
 * aparte (la bonificación, el 10 % extra del saldo a favor) ni suma la pena retenida (cláusula 6.9).
 */
export interface ReporteVentas {
  /** Lo que sigue vendido, ya sin lo devuelto: productos + envío − reclamaciones. */
  totalVendido: number;
  /**
   * Reembolsos y saldo a favor de cancelaciones y devoluciones de cualquier pedido (sin el 10 % extra
   * del saldo a favor). Aparte: no se suma ni se resta del total.
   */
  devuelto: number;
  /**
   * Renglones vivos de los pedidos vendidos, con el cupón prorrateado (×(subtotal − descuento) /
   * subtotal, redondeado por pedido y tipo, como `ventas_por_mes()`).
   */
  productos: number;
  /** El envío cobrado de los pedidos vendidos, menos el que se devolvió por no prestarse. */
  envio: number;
  /** Lo devuelto por una reclamación (defecto, paquetería) de piezas que siguen vendidas. */
  reclamaciones: number;
  /** Nº de pedidos que cuentan como venta. */
  numPedidos: number;
  /** Ticket promedio: totalVendido / numPedidos (0 si no hay ventas). */
  ticketPromedio: number;
}

export interface PedidoVentaRow {
  id: string;
  estado: EstadoPedido;
  subtotal: number | string;
  descuento: number | string | null;
  envio_costo: number | string;
}

export interface RenglonVentaRow {
  pedido_id: string;
  es_preventa: boolean;
  precio_unitario: number | string;
  cantidad: number;
  cancelado_en: string | null;
}

export interface CompensacionVentaRow {
  pedido_id: string;
  causa: string;
  estado: string;
  monto_de_pago: number | string;
  monto_de_saldo: number | string;
}

/**
 * Causas que devuelven dinero de una venta (cancelaciones y devoluciones). Fuera: el excedente y el
 * pago incompleto (no eran venta), el pago tardío (llegó con el pedido ya cancelado) y la bonificación.
 */
export const CAUSAS_DEVUELTO = [
  "revocacion",
  "cancelacion_con_pago",
  "proveedor",
  "retraso",
  "no_liquidado",
  "envio_no_prestado",
  "defecto",
  "paqueteria",
];
/** Ya devuelto o por devolver (sin propuesta, cancelada ni sin efecto). */
export const ESTADOS_DEVUELTO = [
  "esperando_eleccion",
  "por_transferir",
  "transferido",
  "credito_pendiente_cuenta",
  "credito_emitido",
];
/** Devuelven algo que sigue contado en el total: se restan de él (el envío, o piezas que se quedan). */
const CAUSAS_SOBRE_LO_VENDIDO = ["envio_no_prestado", "defecto", "paqueteria", "cancelacion_con_pago"];

function cuentaComoDevuelto(c: CompensacionVentaRow): boolean {
  if (!CAUSAS_DEVUELTO.includes(c.causa) || !ESTADOS_DEVUELTO.includes(c.estado)) return false;
  // Un retraso que espera la elección no canceló su renglón todavía: sigue vendido.
  return !(c.causa === "retraso" && c.estado === "esperando_eleccion");
}

/** a × num / den en centavos enteros, redondeado a la mitad hacia arriba (como `round(x, 2)` de Postgres). */
function prorratear(a: number, num: number, den: number): number {
  if (den <= 0) return a;
  const n = a * num;
  const q = Math.floor(n / den);
  return 2 * (n - q * den) >= den ? q + 1 : q;
}

const VENTAS_VACIAS: ReporteVentas = {
  totalVendido: 0,
  devuelto: 0,
  productos: 0,
  envio: 0,
  reclamaciones: 0,
  numPedidos: 0,
  ticketPromedio: 0,
};

/**
 * Pura (B7 T6; B7-bis T1, 5): las cifras de «Ventas e ingresos», sumadas en centavos. Solo los
 * pedidos en `ESTADOS_VENTA` aportan productos y envío; lo devuelto cuenta de cualquier pedido
 * (también del que se canceló entero o nunca se vendió) y va aparte: no entra en el total.
 */
export function agregarVentas(
  pedidos: PedidoVentaRow[],
  renglones: RenglonVentaRow[],
  compensaciones: CompensacionVentaRow[],
): ReporteVentas {
  const vendidos = new Map<string, PedidoVentaRow>();
  for (const p of pedidos) if (ESTADOS_VENTA.includes(p.estado)) vendidos.set(p.id, p);

  // Renglones vivos por pedido y tipo; el cupón se prorratea por pedido y tipo.
  const vivos = new Map<string, number>();
  for (const r of renglones) {
    if (r.cancelado_en || !vendidos.has(r.pedido_id)) continue;
    const k = `${r.pedido_id}|${r.es_preventa ? "preventa" : "existencia"}`;
    vivos.set(k, (vivos.get(k) ?? 0) + centavos(r.precio_unitario) * r.cantidad);
  }
  let productos = 0;
  for (const [k, monto] of vivos) {
    const p = vendidos.get(k.split("|")[0])!;
    const sub = centavos(p.subtotal);
    productos += prorratear(monto, sub - centavos(p.descuento), sub);
  }

  let envio = 0;
  for (const p of vendidos.values()) envio += centavos(p.envio_costo);

  let devuelto = 0;
  let envioDevuelto = 0;
  let reclamaciones = 0;
  for (const c of compensaciones) {
    if (!cuentaComoDevuelto(c)) continue;
    const monto = centavos(c.monto_de_pago) + centavos(c.monto_de_saldo);
    devuelto += monto;
    if (!vendidos.has(c.pedido_id) || !CAUSAS_SOBRE_LO_VENDIDO.includes(c.causa)) continue;
    if (c.causa === "envio_no_prestado") envioDevuelto += monto;
    else reclamaciones += monto;
  }
  envio -= envioDevuelto;

  const numPedidos = vendidos.size;
  // Revisión de T1: lo devuelto NO se suma. Sumarlo subía el total al cancelar un pedido que nunca
  // se vendió (el anticipo de una preventa en preventa_anticipo, el pago de uno en por_validar).
  const total = productos + envio - reclamaciones;
  if (numPedidos === 0 && devuelto === 0) return { ...VENTAS_VACIAS };
  return {
    totalVendido: total / 100,
    devuelto: devuelto / 100,
    productos: productos / 100,
    envio: envio / 100,
    reclamaciones: reclamaciones / 100,
    numPedidos,
    ticketPromedio: numPedidos === 0 ? 0 : prorratear(total, 1, numPedidos) / 100,
  };
}

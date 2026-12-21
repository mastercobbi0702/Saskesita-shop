/**
 * FX-07/3 (B7-bis T1, 5): los pedidos de la prueba al centavo de Reportes. Cuatro vendidos (uno con
 * cupón, uno con un renglón cancelado por el proveedor y su envío no prestado, uno con preventa y
 * cupón, uno con una devolución parcial y una reclamación) y uno cancelado con su reembolso. Las
 * mismas cifras las usan la prueba unitaria de `agregarVentas` y la de integración de
 * `ventas_por_mes()` (que los siembra en una transacción que se deshace).
 */
import type {
  CompensacionVentaRow,
  PedidoVentaRow,
  RenglonVentaRow,
} from "@/lib/datos/reportes-admin";
import type { EstadoPedido } from "@/types/database";

export interface RenglonFx {
  precio: number;
  cantidad: number;
  es_preventa?: boolean;
  /** Causa de la cancelación del renglón; sin ella, sigue vivo. */
  cancelado?: "proveedor" | "revocacion";
}

export interface CompensacionFx {
  causa: string;
  estado: string;
  monto_de_pago: number;
  monto_de_saldo?: number;
}

export interface PedidoFx {
  clave: string;
  estado: EstadoPedido;
  subtotal: number;
  descuento: number;
  envio_costo: number;
  renglones: RenglonFx[];
  compensaciones: CompensacionFx[];
}

export const PEDIDOS_FX07: PedidoFx[] = [
  // A · cupón: 3 × $333.33 con $33.33 de descuento. Productos $966.66 + envío $150.
  {
    clave: "A",
    estado: "pagado",
    subtotal: 999.99,
    descuento: 33.33,
    envio_costo: 150,
    renglones: [{ precio: 333.33, cantidad: 3 }],
    compensaciones: [],
  },
  // B · renglón cancelado: la preventa de $800 la canceló el proveedor (vuelve su anticipo, $360) y
  // el envío original ya no se prestó ($150 de vuelta). Lo vivo, $250 con el cupón prorrateado
  // (×94,999/105,000): $226.19. Su envío neto, $0.
  {
    clave: "B",
    estado: "pagado",
    subtotal: 1050,
    descuento: 100.01,
    envio_costo: 150,
    renglones: [
      { precio: 250, cantidad: 1 },
      { precio: 800, cantidad: 1, es_preventa: true, cancelado: "proveedor" },
    ],
    compensaciones: [
      { causa: "proveedor", estado: "credito_emitido", monto_de_pago: 360 },
      { causa: "envio_no_prestado", estado: "credito_emitido", monto_de_pago: 150 },
    ],
  },
  // C · preventa liquidada ($1,000) y existencia ($120) con $11.11 de cupón, prorrateado por tipo:
  // preventa $990.08, existencia $118.81 (suman $1,108.89). El retraso que espera su elección no
  // cuenta como devuelto: su renglón sigue vivo hasta que elija.
  {
    clave: "C",
    estado: "entregado",
    subtotal: 1120,
    descuento: 11.11,
    envio_costo: 99.99,
    renglones: [
      { precio: 1000, cantidad: 1, es_preventa: true },
      { precio: 120, cantidad: 1 },
    ],
    compensaciones: [{ causa: "retraso", estado: "esperando_eleccion", monto_de_pago: 45 }],
  },
  // D · devolución parcial: vuelve la pieza de $300 (reembolso por transferir) y por una reclamación
  // de la de $500 se le transfirieron $50 (la pieza sigue vendida: se restan del neto). Una
  // compensación cancelada no cuenta.
  {
    clave: "D",
    estado: "entregado",
    subtotal: 800,
    descuento: 0,
    envio_costo: 0,
    renglones: [
      { precio: 500, cantidad: 1 },
      { precio: 300, cantidad: 1, cancelado: "revocacion" },
    ],
    compensaciones: [
      { causa: "revocacion", estado: "por_transferir", monto_de_pago: 300 },
      { causa: "defecto", estado: "transferido", monto_de_pago: 50 },
      { causa: "revocacion", estado: "cancelada", monto_de_pago: 999 },
    ],
  },
  // E · cancelado con su pago devuelto ($777.77): no es venta, pero lo devuelto sí cuenta. El
  // excedente y la bonificación no son devoluciones de una venta.
  {
    clave: "E",
    estado: "cancelado",
    subtotal: 777.77,
    descuento: 0,
    envio_costo: 0,
    renglones: [{ precio: 777.77, cantidad: 1, cancelado: "revocacion" }],
    compensaciones: [
      { causa: "cancelacion_con_pago", estado: "transferido", monto_de_pago: 700, monto_de_saldo: 77.77 },
      { causa: "excedente", estado: "transferido", monto_de_pago: 10 },
      { causa: "bonificacion", estado: "transferido", monto_de_pago: 20 },
    ],
  },
];

/** «Ventas e ingresos» de estos pedidos, al centavo. */
export const ESPERADO_FX07 = {
  // productos 966.66 + 226.19 + (990.08 + 118.81) + 500
  productos: 2801.74,
  // 150 + (150 − 150) + 99.99 + 0
  envio: 249.99,
  reclamaciones: 50,
  // 2801.74 + 249.99 − 50
  neto: 3001.73,
  // 360 + 150 + 300 + 50 + 777.77
  devuelto: 1637.77,
  // neto + devuelto
  totalVendido: 4639.5,
  numPedidos: 4,
  // 3001.73 / 4 = 750.4325
  ticketPromedio: 750.43,
};

/** Lo que estos pedidos suman a `ventas_por_mes()` en el mes en curso (= «Productos»). */
export const POR_MES_FX07 = {
  existencia: { pedidos: 4, piezas: 6, monto: 1811.66 },
  preventa: { pedidos: 1, piezas: 1, monto: 990.08 },
};

/** Las filas como las leen las consultas de Reportes; `ids` da el id de cada pedido por su clave. */
export function filasFx07(ids: Record<string, string> = {}): {
  pedidos: PedidoVentaRow[];
  renglones: RenglonVentaRow[];
  compensaciones: CompensacionVentaRow[];
} {
  const id = (p: PedidoFx) => ids[p.clave] ?? p.clave;
  return {
    pedidos: PEDIDOS_FX07.map((p) => ({
      id: id(p),
      estado: p.estado,
      subtotal: p.subtotal,
      descuento: p.descuento,
      envio_costo: p.envio_costo,
    })),
    renglones: PEDIDOS_FX07.flatMap((p) =>
      p.renglones.map((r) => ({
        pedido_id: id(p),
        es_preventa: r.es_preventa ?? false,
        precio_unitario: r.precio,
        cantidad: r.cantidad,
        cancelado_en: r.cancelado ? "2026-12-01T10:00:00Z" : null,
      })),
    ),
    compensaciones: PEDIDOS_FX07.flatMap((p) =>
      p.compensaciones.map((c) => ({
        pedido_id: id(p),
        causa: c.causa,
        estado: c.estado,
        monto_de_pago: c.monto_de_pago,
        monto_de_saldo: c.monto_de_saldo ?? 0,
      })),
    ),
  };
}

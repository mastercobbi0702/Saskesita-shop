/**
 * FX-07/3 (B7-bis T1, 5): los pedidos de la prueba al centavo de Reportes. Cuatro vendidos (uno con
 * cupón, uno con un renglón cancelado por el proveedor y su envío no prestado, uno con preventa y
 * cupón, uno con una devolución parcial y una reclamación), uno cancelado con su reembolso y tres que
 * nunca fueron venta (corrección de la revisión de T1): una preventa en preventa_anticipo que canceló
 * el proveedor con su anticipo de vuelta, un pedido en por_validar que canceló la tienda con el pago
 * recibido y una preventa vencida con la pena «retener». Y dos que pasaron por pagado pero ya no son venta
 * (B7-ter T3): uno de vuelta en preventa_anticipo y otro en por_validar. Lo devuelto es una cifra aparte:
 * no mueve «Total vendido». Las mismas cifras las usan la prueba unitaria de `agregarVentas` y la de
 * integración de `ventas_por_mes()` (que los siembra en una transacción que se deshace).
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
  cancelado?: "proveedor" | "revocacion" | "no_liquidado";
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
  /** Nunca pasó por un estado de venta (la siembra de integración no le pone el paso a pagado). */
  nuncaVendido?: boolean;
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
  // (×94,999/105,000): $226.19. Su envío neto, $0. El anticipo nunca se liquidó: no fue venta, así que
  // solo cuenta en «Devuelto», no en «Total vendido».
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
  // E · cancelado con su pago devuelto ($777.77): no es venta, pero lo devuelto sí cuenta en
  // «Devuelto». El excedente y la bonificación no son devoluciones de una venta.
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
  // F · preventa en preventa_anticipo que canceló el proveedor: vuelve su anticipo ($500). Nunca fue
  // venta: cuenta en «Devuelto» y no mueve «Total vendido».
  {
    clave: "F",
    estado: "cancelado",
    subtotal: 1000,
    descuento: 0,
    envio_costo: 0,
    renglones: [{ precio: 1000, cantidad: 1, es_preventa: true, cancelado: "proveedor" }],
    compensaciones: [{ causa: "proveedor", estado: "por_transferir", monto_de_pago: 500 }],
    nuncaVendido: true,
  },
  // G · en por_validar, la tienda lo canceló con el pago recibido ($640, cancelacion_con_pago). Nunca
  // fue venta: cuenta en «Devuelto» y no mueve «Total vendido».
  {
    clave: "G",
    estado: "cancelado",
    subtotal: 640,
    descuento: 0,
    envio_costo: 0,
    renglones: [{ precio: 640, cantidad: 1 }],
    compensaciones: [{ causa: "cancelacion_con_pago", estado: "por_transferir", monto_de_pago: 640 }],
    nuncaVendido: true,
  },
  // H · preventa vencida con la pena «retener» (cláusula 6.9): el anticipo retenido no es venta ni
  // devolución; no aparece en ninguna de las dos cifras.
  {
    clave: "H",
    estado: "cancelado",
    subtotal: 900,
    descuento: 0,
    envio_costo: 0,
    renglones: [{ precio: 900, cantidad: 1, es_preventa: true, cancelado: "no_liquidado" }],
    compensaciones: [],
    nuncaVendido: true,
  },
  // I y J (B7-ter T3, [3]) · pasaron por pagado (la bitácora lo dice) pero hoy no son venta: un mixto que
  // volvió a preventa_anticipo y otro que volvió a por_validar (la reversa de la pena regresa el pedido).
  // Con renglones vivos y sin compensaciones: no cuentan en ninguna cifra ni en «Ventas por mes». Si
  // ventas_por_mes volviera a contar «todo lo que no está cancelado», los sumaría a su mes.
  {
    clave: "I",
    estado: "preventa_anticipo",
    subtotal: 1100,
    descuento: 0,
    envio_costo: 150,
    renglones: [
      { precio: 300, cantidad: 1 },
      { precio: 800, cantidad: 1, es_preventa: true },
    ],
    compensaciones: [],
  },
  {
    clave: "J",
    estado: "por_validar",
    subtotal: 450,
    descuento: 0,
    envio_costo: 99,
    renglones: [{ precio: 450, cantidad: 1 }],
    compensaciones: [],
  },
];

/**
 * «Ventas e ingresos» de estos pedidos, al centavo. «Total vendido» es lo que sigue vendido (productos
 * + envío − reclamaciones); «Devuelto» va aparte y no se suma: F, G y H no lo mueven.
 */
export const ESPERADO_FX07 = {
  // productos 966.66 + 226.19 + (990.08 + 118.81) + 500
  productos: 2801.74,
  // 150 + (150 − 150) + 99.99 + 0
  envio: 249.99,
  reclamaciones: 50,
  // 2801.74 + 249.99 − 50
  totalVendido: 3001.73,
  // B 360 + 150 · D 300 + 50 · E 777.77 · F 500 · G 640
  devuelto: 2777.77,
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

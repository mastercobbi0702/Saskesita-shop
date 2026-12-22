import type { ArticuloCarrito } from "@/lib/carrito/tipos";
import { calcularEnvio } from "@/lib/envio/tarifa";
import type { MetodoPago, Paqueteria } from "@/types/database";

/**
 * Resumen del checkout con el MISMO cálculo que `crear_pedido` (0036 §B1):
 * anticipo mínimo por renglón, anticipo elegido (§9.1), tarifa por piezas,
 * cupón solo de contado, total y lo que se paga hoy. Todo en centavos enteros
 * para redondear igual que `round(…, 2)` de Postgres (mitad hacia arriba).
 */
const centavos = (n: number) => Math.round(n * 100);

/** Anticipo mínimo de un renglón de preventa, en pesos. */
export function anticipoMinimo(
  a: Pick<ArticuloCarrito, "precio" | "cantidad" | "anticipoPct" | "anticipoMinimoMonto">,
): number {
  const total = centavos(a.precio) * a.cantidad;
  const minimo =
    a.anticipoMinimoMonto != null
      ? Math.min(centavos(a.anticipoMinimoMonto) * a.cantidad, total)
      : Math.round((total * (a.anticipoPct ?? 100)) / 100);
  return minimo / 100;
}

export interface RenglonPreventa {
  varianteId: string;
  minimo: number;
  maximo: number;
  elegido: number;
}

export interface EntradaResumen {
  articulos: ArticuloCarrito[];
  /** Anticipo elegido por variante, en pesos; si falta, el mínimo. */
  anticipos: Record<string, number>;
  tarifas: Record<Paqueteria, number>;
  tarifasDesde4: Partial<Record<Paqueteria, number>>;
  umbral: number;
  paqueteria: Paqueteria;
  metodo: MetodoPago;
  /** Descuento ya previsualizado del cupón (solo aplica sin preventa). */
  descuentoCupon: number;
  saldoDisponible: number;
  usarSaldo: boolean;
}

export interface Resumen {
  piezas: number;
  subtotal: number;
  envio: number;
  descuento: number;
  total: number;
  saldoPosterior: number;
  /** Lo que se paga hoy antes del saldo a favor (`a_pagar_hoy` sin saldo). */
  hoy: number;
  saldoAplicado: number;
  /** Lo que se cobra hoy: `hoy` menos el saldo a favor. */
  aPagar: number;
  tienePreventa: boolean;
  mixto: boolean;
  preventa: RenglonPreventa[];
}

export function calcularResumen(e: EntradaResumen): Resumen {
  let piezas = 0;
  let subtotalC = 0;
  let saldoC = 0;
  const preventa: RenglonPreventa[] = [];

  for (const a of e.articulos) {
    const totalC = centavos(a.precio) * a.cantidad;
    piezas += a.cantidad;
    subtotalC += totalC;
    if (!a.esPreventa) continue;
    const minC = centavos(anticipoMinimo(a));
    const pedido = e.anticipos[a.varianteId];
    const pedidoC = Number.isFinite(pedido) ? centavos(pedido) : minC;
    const elegidoC = Math.min(Math.max(pedidoC, minC), totalC);
    saldoC += totalC - elegidoC;
    preventa.push({ varianteId: a.varianteId, minimo: minC / 100, maximo: totalC / 100, elegido: elegidoC / 100 });
  }

  const tienePreventa = preventa.length > 0;
  const envioC = centavos(
    calcularEnvio({
      tarifas: e.tarifas,
      tarifasDesde4: e.tarifasDesde4,
      umbral: e.umbral,
      paqueteria: e.paqueteria,
      piezas,
      subtotal: subtotalC / 100,
      metodo: e.metodo,
    }),
  );
  // Con preventa, crear_pedido rechaza el cupón (CUPON_NO_APLICA_PREVENTA): aquí no descuenta.
  const descC = tienePreventa ? 0 : Math.min(centavos(e.descuentoCupon), subtotalC);
  const totalC = subtotalC - descC + envioC;
  const hoyC = totalC - saldoC;
  const saldoAplC = e.usarSaldo ? Math.min(centavos(e.saldoDisponible), hoyC) : 0;

  return {
    piezas,
    subtotal: subtotalC / 100,
    envio: envioC / 100,
    descuento: descC / 100,
    total: totalC / 100,
    saldoPosterior: saldoC / 100,
    hoy: hoyC / 100,
    saldoAplicado: saldoAplC / 100,
    aPagar: (hoyC - saldoAplC) / 100,
    tienePreventa,
    mixto: tienePreventa && preventa.length < e.articulos.length,
    preventa,
  };
}

/**
 * El saldo a favor cubre TODO el pedido: el pedido queda pagado al confirmarlo
 * (crear_pedido lo aprueba sin monto) y no queda saldo de preventa (docs/legal
 * §4.2: «si el saldo a favor cubre todo el pedido»; B2 T8, A/H10). Si solo
 * cubre el anticipo de una preventa, hoy no se paga nada pero el pedido no
 * queda pagado: falta el saldo cuando llegue.
 */
export function saldoCubreTodo(r: Pick<Resumen, "aPagar" | "saldoAplicado" | "saldoPosterior">): boolean {
  return r.aPagar === 0 && r.saldoAplicado > 0 && r.saldoPosterior === 0;
}

/**
 * Texto debajo del botón (docs/legal §4.5; B2 T8). Vive aquí y no en
 * `antes-de-confirmar.tsx` porque ese módulo se carga perezoso con la copia
 * legal y el botón está en el formulario. Si hoy no hay nada que pagar (el
 * saldo a favor cubre todo el pedido, o el anticipo de una preventa, que queda
 * apartada al confirmar), no hay datos para pagar ni plazo de apartado.
 */
export function textoBajoBoton(
  resumen: Pick<Resumen, "aPagar">,
  metodo: MetodoPago,
  horasContraEntrega: number,
): string {
  if (resumen.aPagar === 0) return "Al confirmar, apartamos tus piezas.";
  if (metodo === "contra_entrega") return `Al confirmar, apartamos tu pedido ${horasContraEntrega} horas.`;
  if (metodo === "mercadopago") return "Al confirmar, te llevamos a Mercado Pago.";
  return "Al confirmar, apartamos tus piezas y te damos los datos para pagar.";
}

/** `items[].anticipo` del payload: solo viaja si supera el mínimo (§3.8); null = el mínimo. */
export function anticipoParaEnviar(r: RenglonPreventa): number | null {
  return r.elegido > r.minimo ? r.elegido : null;
}

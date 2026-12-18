import { NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { pesos } from "@/lib/formato";
import type { Paqueteria } from "@/types/database";

/**
 * Copia legal de la «versión fase 3» que vive en el código. Sale del borrador
 * docs/legal/2026-11-27-borrador-textos-legales.md (§2 Política, §3 ficha,
 * §4.4 casillas, §5 Ayuda). EL ABOGADO AÚN NO LO REVISA: solo se muestra con
 * `pedido_confiable.activo`, y cualquier corrección suya se hace aquí el mismo
 * día que se publica. Módulo puro (sin servidor): lo usan páginas y el checkout.
 *
 * Se parte por peso para el presupuesto de rendimiento: este módulo es el chico
 * (tipos y textos del checkout, la ficha y el carrito, seguro para el cliente);
 * la Política (`politica-fase3.ts`) y las preguntas de Ayuda (`ayuda-fase3.ts`)
 * pesan ~20 KB y solo las cargan, de forma perezosa, Devoluciones y Ayuda.
 * `textos-fase3.ts` reexporta todo para las pruebas.
 */
export type ReglaNoLiquidada = "retener" | "saldo_a_favor";
export type PenaTope = "todo_lo_adelantado" | "anticipo_minimo";

export interface DatosLegales {
  correo: string;
  telefono: string;
  domicilio: string;
  /** Fecha de publicación de los Términos vigentes, p. ej. «1 de diciembre de 2026». */
  fechaPublicacion: string;
  horario: string;
  regla: ReglaNoLiquidada;
  penaTope: PenaTope;
  legado: ReglaNoLiquidada;
  /** «Estafeta $200.00, FedEx $250.00 y Correos de México $100.00». */
  tarifas13: string;
  tarifas4: string;
  /** Dirección de la página de recuperación, sin protocolo. */
  recuperacion: string;
  liquidarDias: number;
  graciaDias: number;
}

/**
 * B4 T5 (C/H3): el desacuerdo con un descuento por daño. T&C 8.5 («Si no estás de acuerdo,
 * puedes acudir a Profeco.») con los teléfonos de T&C 1.5, sin parafrasear (R12). Lo usan el
 * correo `devolucion_recibida` y «Mi pedido».
 */
export const PROFECO_DESACUERDO =
  "Si no estás de acuerdo, puedes acudir a Profeco: Teléfono del Consumidor 55 5568 8722 o 800 468 8722.";

/**
 * B4 T6 (C/H3; T&C 8.4, D2): por qué no se aceptó una devolución (revocación), como lo leen el
 * correo `devolucion_rechazada` y «Mi pedido». 8.4 pide las piezas «sin usar y con todo lo que
 * traían (caja, empaques y accesorios)»; la pieza usada ya no se rechaza: va por descuento con fotos.
 */
export const RECHAZO_DEVOLUCION: Readonly<Record<string, string>> = {
  incompleta: "No pudimos aceptar tu devolución porque las piezas llegaron incompletas.",
  sin_empaque: "No pudimos aceptar tu devolución porque las piezas llegaron sin su empaque original.",
};
/** B4 T6 (D3): regresar las piezas de una devolución rechazada lo paga la tienda. */
export const REGRESO_SIN_COSTO = "Te escribimos por WhatsApp para regresarte tus piezas sin costo para ti.";

/**
 * B4-bis T18 (T&C 7.3): la pieza que se repone por una reclamación viaja a cargo de la tienda. La
 * Ayuda («¿Qué pasa si mi pieza llegó mal?»), sin parafrasear. Lo usan el correo
 * `reposicion_enviada` y «Mi pedido».
 */
export const ENVIOS_DEL_CAMBIO = "Los envíos de ese cambio los pagamos nosotros.";

/**
 * B4 T6 (C/H3): una devolución recibida sin compensación (lo pagado por esas piezas ya estaba
 * comprometido, o el descuento por daño se comió lo que quedaba). Lo leen el correo
 * `devolucion_recibida` y «Mi pedido», para que digan lo mismo y ninguno prometa un reembolso.
 */
export const NADA_POR_DEVOLVER = "No queda nada por devolverte de esas piezas.";
export const NADA_POR_DEVOLVER_CON_DESCUENTO = "Con el descuento no queda nada por devolverte.";

export function listaTarifas(t: Partial<Record<Paqueteria, number>>): string {
  const partes = (Object.keys(NOMBRE_PAQUETERIA) as Paqueteria[])
    .filter((p) => typeof t[p] === "number")
    .map((p) => `${NOMBRE_PAQUETERIA[p]} ${pesos(t[p] as number)}`);
  if (partes.length <= 1) return partes.join("");
  return `${partes.slice(0, -1).join(", ")} y ${partes[partes.length - 1]}`;
}

/** Casilla 2 del checkout (docs/legal §4.4), con su variante. */
export function casillaPena(p: {
  regla: ReglaNoLiquidada;
  penaTope: PenaTope;
  anticipo: number;
  saldo: number;
  minimo: number;
  liquidarDias: number;
  graciaDias: number;
}): string {
  const inicio =
    `Acepto las condiciones de mi preventa: hoy pago ${pesos(p.anticipo)}; cuando llegue tendré ${p.liquidarDias} días desde el aviso, ` +
    `más ${p.graciaDias} de gracia, para pagar el saldo de ${pesos(p.saldo)} o cancelar y recuperar lo que pagué. ` +
    "Si no pago ni cancelo en ese plazo, la preventa se cancela y ";
  if (p.regla === "saldo_a_favor") return `${inicio}lo que pagué queda como saldo a favor, que no caduca (cláusula 6.9).`;
  if (p.penaTope === "anticipo_minimo") {
    return `${inicio}pierdo, como pena, el anticipo mínimo de ${pesos(p.minimo)}; lo demás que haya pagado me lo devuelven (cláusula 6.9).`;
  }
  return `${inicio}pierdo, como pena, todo lo que haya pagado por ella; el envío no forma parte de la pena (cláusula 6.9).`;
}

/** Último punto de «Tus derechos en una preventa» (docs/legal §3.2). */
export function importantePreventa(p: { regla: ReglaNoLiquidada; penaTope: PenaTope; minimo: number }): string {
  const inicio = "Importante: si no pagas el saldo ni cancelas antes de que terminen tus días de gracia, ";
  if (p.regla === "saldo_a_favor") return `${inicio}lo que pagaste queda como saldo a favor.`;
  if (p.penaTope === "anticipo_minimo") return `${inicio}pierdes el anticipo mínimo de ${pesos(p.minimo)}.`;
  return `${inicio}pierdes lo que adelantaste por esta preventa (el envío no).`;
}

/** Carrito mixto, versión larga (docs/legal §3.5). */
export function avisoMixto(llegada: string): string {
  return (
    `Tu pedido trae piezas en existencia y en preventa. Te lo enviamos completo cuando llegue la preventa (aprox. ${llegada}) y esté pagada. ` +
    "Si la preventa se cancela (porque tú la cancelas, porque el proveedor la cancela o porque no pagas el saldo a tiempo), te enviamos lo de existencia sin costo extra. " +
    "Si la preventa no llega en la fecha estimada, te preguntamos si prefieres esperar o que te enviemos ya lo de existencia; ese segundo envío lo pagas tú."
  );
}

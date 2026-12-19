import type { Semaforo } from "@/lib/comprobantes/revision";
import { recibidoVigente } from "@/lib/mi-pedido/reglas";
import { diasHabilesEntre, finDelDiaHabil, type Inhabiles } from "@/lib/plazos/dias-habiles";

/**
 * Reglas de presentación de «Reembolsos y créditos» (spec pedido confiable
 * §8.2, §8.3; A.2, A.5). Sin servidor ni BD: los semáforos reciben los
 * días inhábiles ya cargados. Los valores de los tipos son los CHECK de 0036.
 */

export type CausaCompensacion =
  | "proveedor" | "retraso" | "no_liquidado" | "pago_tardio" | "cancelacion_con_pago"
  | "excedente" | "revocacion" | "defecto" | "paqueteria" | "envio_no_prestado"
  // B4 T9 (C/H5; 0048 §1): la bonificación de la LFPC, un pago aparte de la bolsa.
  | "bonificacion"
  // B4 T14 (0048 §1 y §10.2): lo recibido de un pago incompleto al vencer el plazo.
  | "pago_incompleto";
export type OpcionCompensacion = "reembolso" | "credito" | "esperar" | "efectivo" | "abonar_saldo";
export type EstadoCompensacion =
  | "propuesta" | "esperando_eleccion" | "por_transferir" | "transferido"
  | "credito_pendiente_cuenta" | "credito_emitido" | "sin_efecto" | "cancelada";
export type TipoDevolucion = "revocacion" | "defecto" | "faltante" | "distinto" | "paquete_perdido";

export const ETIQUETA_CAUSA: Record<CausaCompensacion, string> = {
  proveedor: "El proveedor canceló",
  retraso: "Retraso de más de 90 días",
  no_liquidado: "Preventa no liquidada",
  pago_tardio: "Pago tardío",
  cancelacion_con_pago: "Cancelamos un pedido pagado",
  excedente: "Pago de más",
  revocacion: "La clienta canceló o devolvió",
  defecto: "Pieza dañada, incompleta o distinta",
  paqueteria: "Paquete dañado o perdido",
  envio_no_prestado: "Envío que ya no se hizo",
  bonificacion: "Bonificación",
  pago_incompleto: "Lo recibido de un pago incompleto",
};

/**
 * B4 T9 (C/H5; T&C 9.4 y 13.2, LFPC 92 y 92 Ter, D8): supuestos cerrados de la bonificación, los
 * del CHECK `bonificacion_supuesto` (0048 §1). La registra la administradora cuando la clienta la pide.
 */
export type SupuestoBonificacion = "entrega_tardia" | "cancelacion_tienda" | "paqueteria" | "defecto";
export const SUPUESTOS_BONIFICACION: readonly { valor: SupuestoBonificacion; etiqueta: string }[] = [
  { valor: "entrega_tardia", etiqueta: "Entrega tardía" },
  { valor: "cancelacion_tienda", etiqueta: "Cancelamos su compra" },
  { valor: "paqueteria", etiqueta: "Paquete perdido o dañado" },
  { valor: "defecto", etiqueta: "Pieza con defecto, incompleta o distinta" },
];
export const esSupuestoBonificacion = (v: unknown): v is SupuestoBonificacion =>
  SUPUESTOS_BONIFICACION.some((s) => s.valor === v);

const SUPUESTO_DE_CAUSA: Partial<Record<string, SupuestoBonificacion>> = {
  retraso: "entrega_tardia",
  proveedor: "cancelacion_tienda",
  cancelacion_con_pago: "cancelacion_tienda",
  paqueteria: "paqueteria",
  defecto: "defecto",
};

/** El supuesto que el enlace de «Reembolsos y créditos» preselecciona según la causa (null: ninguno). */
export function supuestoDeCausa(causa: string): SupuestoBonificacion | null {
  return Object.hasOwn(SUPUESTO_DE_CAUSA, causa) ? (SUPUESTO_DE_CAUSA[causa] ?? null) : null;
}

/** Lo que hace falta del pedido para la base de la bonificación (espejo de registrar_bonificacion_pedido). */
export interface DatosBonificacion {
  pagos: readonly { estado: string; monto: number | string; monto_recibido: number | string | null }[];
  /** `pedidos.saldo_aplicado` (S de `_bolsa`). */
  saldoAplicado: number;
  /** Lo que llegó en rondas rechazadas por «monto incompleto» (`recibidoSinRegistrar`). */
  recibidoParcial: number;
  subtotal: number;
  descuento: number;
  renglones: readonly RenglonBonificacion[];
}

/** Un renglón del pedido; sin `es_preventa` cuenta como existencia (precio × cantidad). */
export interface RenglonBonificacion {
  id: string;
  precio_unitario: number;
  cantidad: number;
  es_preventa?: boolean;
  anticipo_monto?: number;
  saldo_monto?: number;
  cancelado_en?: string | null;
  /** B4-bis T16: está en una devolución recibida (se canceló ya liquidada; su saldo no se puso en 0). */
  devuelta?: boolean;
}

const centavos = (n: number | string) => Math.round(Number(n) * 100);

/**
 * Lo pagado por un renglón, en centavos (0048 §5.3, B4-bis T16): la existencia, su precio; una
 * preventa viva o devuelta, el precio menos el saldo que falta (sin liquidar, eso es el anticipo); una
 * preventa cancelada de otro modo (vencida, del proveedor, por retraso o revocada antes de liquidar:
 * la cancelación pone el saldo en 0), su anticipo.
 */
function pagadoDelRenglon(i: RenglonBonificacion): number {
  const total = centavos(i.precio_unitario) * Number(i.cantidad);
  if (!i.es_preventa) return total;
  if (!i.cancelado_en || i.devuelta) return total - centavos(i.saldo_monto ?? 0);
  return centavos(i.anticipo_monto ?? 0);
}

/**
 * Base de la bonificación (0048 §5.3): R + S de `_bolsa` (aunque ya se esté devolviendo). Desde B4 T14
 * R de `_bolsa` ya incluye lo que llegó en un pago incompleto (`_recibido_sin_registrar`): aquí R son
 * los pagos aprobados y `recibidoParcial` va aparte, misma suma. Con piezas, a lo más lo pagado por
 * ellas con el descuento del pedido prorrateado. B4-bis T16: cada id de `itemIds` es UNA pieza (el id
 * repetido elige más piezas del mismo renglón, hasta su cantidad); de una preventa sin liquidar cuenta
 * el anticipo; y la cuenta va en centavos enteros, con una sola división por renglón y otra para el
 * descuento, redondeando como `round(…, 2)` de la BD (antes, en coma flotante, 1,500.50 × 0.21 daba
 * 315.10 y la BD 315.11).
 */
export function baseBonificacion(d: DatosBonificacion, itemIds: readonly string[] | null): number {
  const r = d.pagos
    .filter((p) => p.estado === "aprobado")
    .reduce((s, p) => s + centavos(p.monto_recibido ?? p.monto), 0);
  let base = r + centavos(d.saldoAplicado) + centavos(d.recibidoParcial);
  if (itemIds && itemIds.length > 0) {
    const piezas = new Map<string, number>();
    for (const id of itemIds) piezas.set(id, (piezas.get(id) ?? 0) + 1);
    const suma = d.renglones.reduce((s, i) => {
      const cantidad = Number(i.cantidad);
      const n = Math.min(piezas.get(i.id) ?? 0, cantidad);
      return n > 0 ? s + Math.round((pagadoDelRenglon(i) * n) / cantidad) : s;
    }, 0);
    const subtotal = centavos(d.subtotal);
    const valor = subtotal ? Math.round((suma * (subtotal - centavos(d.descuento ?? 0))) / subtotal) : suma;
    base = Math.min(base, valor);
  }
  return base / 100;
}

/** El 20 % de la base, redondeado a centavos como `round(0.20 * v_base, 2)` (nunca hay empate: centavos / 5). */
export function minimoBonificacion(base: number): number {
  return Math.round(centavos(base) / 5) / 100;
}

export const ETIQUETA_OPCION: Record<OpcionCompensacion, string> = {
  reembolso: "Reembolso por transferencia",
  credito: "Saldo a favor",
  esperar: "Prefiere esperar",
  efectivo: "Efectivo en un punto de entrega",
  abonar_saldo: "Abonar al saldo de su preventa",
};

export const ETIQUETA_ESTADO_COMPENSACION: Record<EstadoCompensacion, string> = {
  propuesta: "Propuesta sin confirmar",
  esperando_eleccion: "Esperando su elección",
  por_transferir: "Por transferir",
  transferido: "Transferido",
  credito_pendiente_cuenta: "Saldo a favor pendiente de cuenta",
  credito_emitido: "Saldo a favor emitido",
  sin_efecto: "Sin efecto",
  cancelada: "Cancelada",
};

export const ETIQUETA_TIPO_DEVOLUCION: Record<TipoDevolucion, string> = {
  revocacion: "Cancelación después de recibir",
  defecto: "Pieza dañada o con defecto",
  faltante: "Faltan piezas",
  distinto: "Llegó una pieza distinta",
  paquete_perdido: "Paquete perdido",
};

/**
 * Lista cerrada de A.2 (NMX 5.2.1.4, a validar por el abogado: pregunta 10), por tipo
 * (B4 T6, 0048 §4.4). Una revocación se rechaza si llegó incompleta o sin su empaque (T&C 8.4);
 * la pieza usada ya no: va por «Recibir con descuento por daño» (D2). Una reclamación, solo
 * «no procede», con la explicación que lee la clienta.
 */
export const MOTIVOS_RECHAZO_DEVOLUCION = {
  revocacion: [
    { valor: "incompleta", etiqueta: "Llegó incompleta" },
    { valor: "sin_empaque", etiqueta: "Llegó sin su empaque" },
  ],
  reclamacion: [{ valor: "no_procede", etiqueta: "No procede" }],
} as const;
export type MotivoRechazoDevolucion =
  (typeof MOTIVOS_RECHAZO_DEVOLUCION)[keyof typeof MOTIVOS_RECHAZO_DEVOLUCION][number]["valor"];

/**
 * B4 T6 (C/H3): espejo de la guarda de rechazar_devolucion (0048 §4.4). Una revocación solo se
 * rechaza mientras está solicitada (recibirla es aceptarla, T&C 8.5); una reclamación, también ya
 * recibida (la tienda revisó la pieza y no procede).
 */
export function puedeRechazarDevolucion(d: { tipo: TipoDevolucion; estado: string }): boolean {
  return d.estado === "solicitada" || (d.estado === "recibida" && d.tipo !== "revocacion");
}

/** COH-15: la dueña solo descarta una propuesta con uno de estos motivos. */
export const MOTIVOS_DESCARTE_RETRASO = [
  { valor: "ya_llego", etiqueta: "Ya llegó" },
  { valor: "si_viene_con_fecha", etiqueta: "Sí viene: ya moví la fecha estimada" },
] as const;

const DIA = 86_400_000;

/** COH-14: el plazo del reembolso arranca en greatest(elegido_en, disponible_desde). */
export function inicioPlazoReembolso(c: {
  elegido_en: string | null;
  disponible_desde: string | null;
}): string | null {
  if (!c.elegido_en) return c.disponible_desde;
  if (!c.disponible_desde) return c.elegido_en;
  return Date.parse(c.disponible_desde) > Date.parse(c.elegido_en) ? c.disponible_desde : c.elegido_en;
}

/** «Por transferir»: ámbar a los 3 días hábiles oficiales; rojo pasado `transferir_antes_de`. */
export function semaforoReembolso(
  c: { elegido_en: string | null; disponible_desde: string | null; transferir_antes_de: string | null },
  inhabiles: Inhabiles,
  ahora: Date = new Date(),
): Semaforo {
  if (c.transferir_antes_de && ahora.getTime() > Date.parse(c.transferir_antes_de)) return "rojo";
  const inicio = inicioPlazoReembolso(c);
  if (inicio && diasHabilesEntre(inicio, ahora, inhabiles, true) >= 3) return "ambar";
  return "normal";
}

/**
 * B4 T7 (C/H4; T&C 10.7 y 11.1, D7): un reembolso (o el efectivo por entregar) se cambia a saldo a
 * favor mientras no se haya transferido, si «saldo a favor» está entre sus opciones. Espejo de
 * `_validar_eleccion` (0036) en `por_transferir`; de saldo a favor ya no se vuelve a transferencia.
 * Sin excepciones: desde B4-bis T16 `_aplicar_eleccion` (0048 §11) ya no rechaza el cambio de un
 * retraso que canceló el pedido entero.
 */
export function puedeCambiarASaldo(c: { estado: string; opciones: readonly string[]; causa: string }): boolean {
  return c.estado === "por_transferir" && c.opciones.includes("credito");
}

/** Por WhatsApp el reembolso espera 24 h antes de poder transferirse (§3.6). */
export function puedeTransferirYa(c: { disponible_desde: string | null }, ahora: Date = new Date()): boolean {
  return !c.disponible_desde || Date.parse(c.disponible_desde) <= ahora.getTime();
}

/** Cuándo `programar_recordatorios` (3f) la ofrece sola: fin del N-ésimo hábil oficial. */
export function saleSolaEl(propuestaEn: string, diasOferta: number, inhabiles: Inhabiles): Date {
  return finDelDiaHabil(propuestaEn, diasOferta, inhabiles, true);
}

export function semaforoPropuesta(
  propuestaEn: string,
  diasOferta: number,
  inhabiles: Inhabiles,
  ahora: Date = new Date(),
): Semaforo {
  return saleSolaEl(propuestaEn, diasOferta, inhabiles).getTime() - ahora.getTime() < DIA ? "ambar" : "normal";
}

/** Reclamaciones (LFPC 93): ámbar a los 10 días; rojo pasado `responder_antes_de` (15 días). */
export function semaforoReclamacion(
  r: { desde: string; responderAntesDe: string | null },
  ahora: Date = new Date(),
): Semaforo {
  const desde = Date.parse(r.desde);
  const limite = r.responderAntesDe ? Date.parse(r.responderAntesDe) : desde + 15 * DIA;
  if (ahora.getTime() > limite) return "rojo";
  return ahora.getTime() - desde >= 10 * DIA ? "ambar" : "normal";
}

/** COH-09: sin guía pasados N hábiles desde el aviso; no caduca, solo se avisa. */
export function devolucionSinGuia(
  d: { estado: string; enviado_en: string | null; recibida_en: string | null; avisado_en: string },
  diasEnvio: number,
  inhabiles: Inhabiles,
  ahora: Date = new Date(),
): boolean {
  return (
    d.estado === "solicitada" &&
    !d.enviado_en &&
    !d.recibida_en &&
    diasHabilesEntre(d.avisado_en, ahora, inhabiles) > diasEnvio
  );
}

const FUERA_DE_LA_BOLSA = new Set(["cancelada", "sin_efecto", "propuesta"]);

const RECIBIDAS = new Set(["recibida", "compensada"]);

/** Una ronda de comprobantes del pago, con lo que llegó si fue de «monto incompleto» (0048 §10.0). */
export interface RondaDePago {
  ronda: number;
  estado_revision: string;
  faltante: number | string | null;
  recibido: number | string | null;
}

/**
 * El `bp` de `_bolsa` (0036 §A): R − Kp. Kp suma lo que retuvo un descuento por
 * daño en las devoluciones recibidas (0048 §5.1, C/H3): eso ya no se devuelve.
 * La bonificación no cuenta en Kp: es un pago aparte (0048 §5.1, C/H5).
 * B4 T14 (0048 §10.1): R también cuenta lo que llegó en la ronda vigente de «monto incompleto»
 * de cada pago sin aprobar (`recibidoVigente`), si el pago trae sus `comprobantes`.
 */
export function bpDe(
  pagos: {
    estado: string;
    monto: number | string;
    monto_recibido: number | string | null;
    comprobantes?: readonly RondaDePago[] | null;
  }[],
  comps: { estado: string; monto_de_pago: number | string; causa?: string }[],
  devoluciones: { estado: string; descuento_retenido_pago: number | string | null }[] = [],
): number {
  const r = pagos.reduce(
    (s, p) =>
      s +
      (p.estado === "aprobado"
        ? Number(p.monto_recibido ?? p.monto)
        : recibidoVigente(
            (p.comprobantes ?? []).map((c) => ({
              ronda: Number(c.ronda),
              estado: c.estado_revision,
              faltante: c.faltante === null ? null : Number(c.faltante),
              recibido: c.recibido === null ? null : Number(c.recibido),
            })),
          )),
    0,
  );
  const kp =
    comps
      .filter((c) => !FUERA_DE_LA_BOLSA.has(c.estado) && c.causa !== "bonificacion")
      .reduce((s, c) => s + Number(c.monto_de_pago), 0) +
    devoluciones
      .filter((d) => RECIBIDAS.has(d.estado))
      .reduce((s, d) => s + Number(d.descuento_retenido_pago ?? 0), 0);
  return Math.round((r - kp) * 100) / 100;
}

const ESPERA_DE_PREVENTA = new Set(["preventa_anticipo", "por_validar", "pagado", "en_preparacion"]);

/**
 * ¿«Devolución recibida» (revocación) cancela el pedido? Espejo de `marcar_devolucion_recibida` (0036):
 * `v_espera` = lo de existencia ya salió y el pedido sigue esperando la preventa; entonces solo vuelven
 * las piezas que no son de preventa y el pedido no se cancela. Sin espera, se cancela si ningún renglón
 * vivo queda fuera de las piezas. Sin piezas que reingresar, la devolución queda recibida y no cancela.
 */
export function recibirCancelaElPedido(f: {
  pedido_item_ids: string[] | null;
  estado: string;
  existencia_enviada_en: string | null;
  renglones: { id: string; cancelado_en: string | null; es_preventa: boolean }[];
}): boolean {
  const espera = f.existencia_enviada_en !== null && ESPERA_DE_PREVENTA.has(f.estado);
  const vivos = f.renglones.filter((r) => r.cancelado_en === null);
  const piezas = vivos.filter(
    (r) => (f.pedido_item_ids === null || f.pedido_item_ids.includes(r.id)) && (!espera || !r.es_preventa),
  );
  return !espera && piezas.length > 0 && piezas.length === vivos.length;
}

/**
 * B4 T5 (D1): valor pagado de las piezas que vuelven, sobre el que se mide el tope del descuento
 * por daño. Espejo de `_recibir_devolucion` (0048 §4.1, COH-06): las piezas vivas de la
 * devolución (sin la preventa que espera), sin envío y con el descuento del pedido prorrateado.
 */
export function valorPiezasDevueltas(f: {
  pedido_item_ids: string[] | null;
  estado: string;
  existencia_enviada_en: string | null;
  subtotal: number;
  descuento: number;
  renglones: { id: string; cancelado_en: string | null; es_preventa: boolean; precio_unitario: number; cantidad: number }[];
}): number {
  const espera = f.existencia_enviada_en !== null && ESPERA_DE_PREVENTA.has(f.estado);
  const suma = f.renglones
    .filter(
      (r) =>
        r.cancelado_en === null &&
        (f.pedido_item_ids === null || f.pedido_item_ids.includes(r.id)) &&
        (!espera || !r.es_preventa),
    )
    .reduce((s, r) => s + Number(r.precio_unitario) * Number(r.cantidad), 0);
  const factor = Number(f.subtotal) ? 1 - Number(f.descuento ?? 0) / Number(f.subtotal) : 1;
  return Math.round(suma * factor * 100) / 100;
}

/**
 * B4-bis T18b: los renglones de «Reponer la pieza» y con cuántas arranca cada uno. Espejo de
 * `reponer_pieza` (0048 §13): renglones vivos de la reclamación (todo el pedido si no nombra piezas) y,
 * en un mixto que espera la preventa con lo de existencia enviado, sin la preventa (el criterio de
 * `soloExistencia` en acciones-devoluciones.ts). Cada pieza sale del inventario, así que arranca en 1,
 * no en todas las que compró; si la reclamación nombra varias piezas, en 0, para que la dueña elija.
 */
export function piezasAReponer(f: {
  pedido_item_ids: string[] | null;
  estado: string;
  existencia_enviada_en: string | null;
  renglones: {
    id: string;
    producto_nombre: string;
    variante_desc: string | null;
    cantidad: number;
    cancelado_en: string | null;
    es_preventa: boolean;
  }[];
}): { id: string; descripcion: string; cantidad: number; inicial: number }[] {
  const espera = f.existencia_enviada_en !== null && ESPERA_DE_PREVENTA.has(f.estado);
  const inicial = f.pedido_item_ids !== null && f.pedido_item_ids.length > 1 ? 0 : 1;
  return f.renglones
    .filter(
      (r) =>
        r.cancelado_en === null &&
        (f.pedido_item_ids === null || f.pedido_item_ids.includes(r.id)) &&
        (!espera || !r.es_preventa),
    )
    .map((r) => ({
      id: r.id,
      descripcion: [r.producto_nombre, r.variante_desc].filter(Boolean).join(" · "),
      cantidad: Number(r.cantidad),
      inicial,
    }));
}

/** El tope (D1): el % de la configuración, acotado de 1 a 50 como la BD (20 si no es número), en centavos. */
export function topeDescuentoDano(valor: number, pct: number): number {
  const p = Number.isFinite(pct) ? Math.min(Math.max(pct, 1), 50) : 20;
  return Math.round(valor * p) / 100;
}

/**
 * Espejo de `_opciones_devolucion` (3e): efectivo solo en contra entrega (COH-13).
 * shortcut: la BD exige además un pago contra_entrega aprobado con monto > 0; aquí basta el método, porque se usa solo con Bp > 0 (donde coincide). Si se usara sin ese filtro, pasar el pedido.
 */
export function opcionesDevolucion(metodoPago: string | null): OpcionCompensacion[] {
  return metodoPago === "contra_entrega" ? ["efectivo", "reembolso", "credito"] : ["reembolso", "credito"];
}

function palabras(t: string): string[] {
  return t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/\s+/)
    .filter((p) => p.length > 2);
}

/** Ayuda visual de «titular frente al pedido»: decide la dueña, no el sistema. */
export function titularCoincide(titular: string | null, nombre: string | null): boolean {
  if (!titular || !nombre) return false;
  const delTitular = new Set(palabras(titular));
  return palabras(nombre).some((p) => delTitular.has(p));
}

/** Igual que `_pedido_por_numero` (3c): SK-01023, sk-1023, 1023 y #1023. */
export function normalizarNumeroPedido(crudo: string): string | null {
  const digitos = crudo.trim().replace(/^(sk-|#)/i, "");
  if (!/^\d{1,9}$/.test(digitos)) return null;
  return `SK-${digitos.padStart(5, "0")}`;
}

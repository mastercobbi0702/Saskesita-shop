/**
 * Forma exacta de lo que devuelve `public.mi_pedido(p_numero, p_token, p_auth_uid)`
 * (0036 §C, fase 3c). Contrato: docs/superpowers/plans/2026-11-28-fase3-mapa.md §3.8.
 *
 * Solo tipos. La tienda web (3g) llama la RPC con service role desde el servidor
 * y nunca por GET. Fechas: `timestamptz` llega como texto ISO y `date` como
 * "AAAA-MM-DD". Montos: number. Ningún campo trae el id del pago.
 */
import type { Database } from "@/types/supabase";

type Enums = Database["public"]["Enums"];

export type EstadoPedido = Enums["estado_pedido"];

/** Paso que ve la clienta (spec §1.6). */
export type PasoMiPedido =
  | "cancelado"
  | "entregado"
  | "enviado"
  | "preparando"
  | "pago_verificado"
  | "comprobante_recibido"
  | "apartado"
  | "llego"
  | "liquidar"
  | "liquidar_vencido"
  | "pagas_al_recibir"
  | "esperando_pago"
  | "pago_no_aceptado";

export type TipoMiPedido = "contado" | "preventa" | "mixto" | "contra_entrega";

/** Por qué no se puede subir (códigos estables; `mensajeDeError` de 3g los traduce). */
export type MotivoNoSubir =
  | "PAGO_NO_PENDIENTE"
  | "PAGO_NO_ACEPTA_COMPROBANTE"
  | "PEDIDO_CERRADO"
  | "LIMITE_COMPROBANTES";

export type EstadoRevision = "en_revision" | "aceptado" | "rechazado" | "sustituido" | "archivado";

/** Un cambio de estado (de la bitácora), la creación o la llegada de la preventa. */
export interface EventoLinea {
  paso: EstadoPedido | "creado" | "llego";
  fecha: string;
}

export interface RenglonMiPedido {
  id: string;
  producto_nombre: string;
  variante_desc: string | null;
  cantidad: number;
  precio_unitario: number;
  es_preventa: boolean;
  anticipo_monto: number;
  saldo_monto: number;
  llegada_prometida: string | null;
  llegada_registrada_en: string | null;
  cancelado_en: string | null;
  cancelacion_causa: "proveedor" | "retraso" | "no_liquidado" | "revocacion" | null;
  detalles_empaque: string | null;
}

export interface TotalesMiPedido {
  subtotal: number;
  descuento: number;
  envio: number;
  total: number;
  saldo_aplicado: number;
  /** Σ recibido de los pagos aprobados. */
  pagado: number;
  por_pagar_ahora: number;
}

/** Comprobante en revisión del pago vigente. `id` solo viene si es propio (para «Reemplazar»). */
export interface ComprobanteDeRonda {
  id: string | null;
  subido_en: string;
  estado: "en_revision";
  propio: boolean;
}

export interface RondaPrevia {
  ronda: number;
  estado: "rechazado" | "archivado" | "aceptado";
  motivo_rechazo: string | null;
  revisado_en: string | null;
  /** 0047 (B3-bis T21): lo que faltó en un rechazo de «monto incompleto»; null en los demás. */
  faltante: number | null;
}

export interface PagoMiPedido {
  concepto: "completo" | "anticipo" | "saldo" | "envio_extra";
  /** Enmienda de 3c: con `mercadopago`, 3h muestra `BotonPagarMP`. */
  tipo: Enums["metodo_pago"];
  monto: number;
  vence_en: string | null;
  puede_subir: boolean;
  motivo_no_subir: MotivoNoSubir | null;
  puede_reemplazar: boolean;
  intentos_restantes: number;
  ronda: ComprobanteDeRonda[];
  rondas_previas: RondaPrevia[];
}

export interface DatosBancarios {
  banco: string | null;
  clabe: string | null;
  titular: string | null;
}

/** Por enlace, `calle` es null; con la sesión de la dueña, completa. */
export interface EnvioMiPedido {
  destinatario: string | null;
  calle: string | null;
  colonia: string | null;
  ciudad: string | null;
  cp: string | null;
  punto_entrega: string | null;
  paqueteria: Enums["paqueteria"] | null;
  guia: string | null;
  guia_existencia: string | null;
}

export type OrigenCancelacion =
  | "panel"
  | "plazo"
  | "preventa_vencida"
  | "proveedor"
  | "retraso"
  | "sistema"
  | "sistema_anterior"
  | "clienta";

export interface CancelacionMiPedido {
  motivo: string | null;
  cancelado_en: string | null;
  origen: OrigenCancelacion | null;
  /** Hasta cuándo se acepta un comprobante tardío (plazo, proveedor o clienta). */
  tardio_hasta: string | null;
}

export type CausaCompensacion =
  | "proveedor"
  | "retraso"
  | "no_liquidado"
  | "pago_tardio"
  | "cancelacion_con_pago"
  | "excedente"
  | "revocacion"
  | "defecto"
  | "paqueteria"
  | "envio_no_prestado"
  // B4 T9 (C/H5): la bonificación de la LFPC, un pago aparte (0048 §5.3).
  | "bonificacion"
  // B4 T14 (0048 §10.2; T&C 8.3): venció el plazo con lo recibido de un pago incompleto.
  | "pago_incompleto";

export type OpcionCompensacion = "reembolso" | "credito" | "esperar" | "efectivo" | "abonar_saldo";

export type EstadoCompensacion =
  | "propuesta"
  | "esperando_eleccion"
  | "por_transferir"
  | "transferido"
  | "credito_pendiente_cuenta"
  | "credito_emitido"
  | "sin_efecto"
  | "cancelada";

/** La llena 3e (`_mi_pedido_compensaciones`); en 3c siempre llega `[]`. */
export interface CompensacionMiPedido {
  id: string;
  causa: CausaCompensacion;
  monto_de_pago: number;
  monto_de_saldo: number;
  bono_pct: number;
  opciones: OpcionCompensacion[];
  estado: EstadoCompensacion;
  requiere_codigo: boolean;
  requiere_sesion: boolean;
  sin_caducidad: boolean;
  /** D12 (3b `reembolso_por`): con "mercadopago" el reembolso vuelve a la cuenta de Mercado Pago y no se pide CLABE. */
  reembolso_por: "transferencia" | "mercadopago";
  /**
   * B4-bis T17 (0048 §12): el saldo a favor que recibiría si lo elige, o el que ya se emitió (lo mismo
   * que pide el código: `monto_credito` ya emitido o pendiente de cuenta; si no, `_credito_de`, con el
   * 10 % extra si lo lleva, aunque la parte pagada con saldo ya haya vuelto). Opcional para los
   * literales de prueba.
   */
  credito?: number;
  /**
   * B5 T13 (9, revisión; FX-01/12; 0049): lo que se le devolvió y cuándo (`compensaciones.monto_transferir`
   * y `transferido_en`). «Lo que sigue» dice «Te devolvimos $… el …» cuando ya está `transferido`.
   * Opcionales para los literales de prueba.
   */
  monto_transferir?: number | null;
  transferido_en?: string | null;
  /**
   * B6 T10 (9; 0049): cómo se le devolvió (`compensaciones.medio_devolucion`); null antes de marcarla.
   * Con "efectivo", la bonificación se «entrega» («Te entregamos tu bonificación…»). Opcional para los literales.
   */
  medio_devolucion?: "transferencia" | "efectivo" | "mercadopago" | null;
  /**
   * B7-quater T1 ([3]; 0049, D-d): la que devuelve el saldo de una preventa caída que la dueña registró como
   * transferido a tiempo (aprobar_revision; SIN_PENA_PREVENTA o SALDO_A_TIEMPO_PREVENTA en la bitácora).
   * «Cancelamos tu preventa» ya no dice «porque no recibimos tu saldo…». Opcional para los literales.
   */
  saldo_a_tiempo?: boolean;
}

/** B7-bis T1 (4): la llena `mi_pedido` (0047) desde los renglones que canceló el vencimiento (`no_liquidado`). */
export interface PreventaVencidaMiPedido {
  productos: string[];
  gracia_hasta: string | null;
  /**
   * La que se aplicó (aviso del vencimiento; sin él, de las compensaciones). Revisión de T1, ronda 2:
   * "sin_pena" = después la dueña no aplicó la pena y devolvió lo adelantado (SIN_PENA_PREVENTA).
   */
  regla: "retener" | "saldo_a_favor" | "sin_pena";
  pena_tope: "todo_lo_adelantado" | "anticipo_minimo";
  adelantado: number;
  minimo: number;
}

/** La llena 3e (`_mi_pedido_cancelacion`). */
export interface CancelarMiPedido {
  puede_cancelar: boolean;
  solo_preventa: boolean;
  /** 3e: lo de existencia de un mixto ya salió (decisión 7): solo se cancela la preventa. */
  existencia_enviada?: boolean;
  cancelar_hasta: string | null;
  devolucion: null | {
    id: string;
    estado: "solicitada" | "recibida" | "compensada" | "rechazada";
    devolver_hasta: string | null;
    enviar_antes_de: string | null;
    /** B4 T5 (C/H3; T&C 8.5): lo que de verdad se retuvo por un daño demostrable con fotos (T6), y por qué. */
    descuento_dano?: number | null;
    descuento_motivo?: string | null;
    /** B4 T6: por qué no se aceptó la devolución (la llena `_mi_pedido_cancelacion` desde la Tarea 6). */
    motivo_rechazo?: "pieza_usada" | "incompleta" | "sin_empaque" | "no_procede" | null;
    /** B7-bis T1 (3): la compensación de la devolución, para decir en qué va su dinero. */
    compensacion_id?: string | null;
  };
  /**
   * B4 T10 (C/H8; T&C 8.1, D12): lo de existencia de un mixto atrasado que ya salió mientras
   * el pedido espera la preventa. `puede`: dentro de los 5 días hábiles desde `entregada_en`
   * (abierta sin fecha) y sin otra devolución abierta; `item_ids`: las piezas que se devuelven.
   * `null` (u omitido en los literales de prueba) en cualquier otro caso.
   */
  devolver_existencia?: DevolverExistenciaMiPedido | null;
  /**
   * B4-bis T15: si un pago tardío todavía reactivaría el pedido cancelado
   * (`_pedido_reactivable` de la 0048, la guarda de aprobar_revision). Opcional para los literales.
   */
  reactivable?: boolean;
  /**
   * B4-bis T18 (T&C 7.3; 0048 §13): las piezas que la tienda le volvió a mandar por una reclamación
   * («Te enviamos otra pieza»), con la guía si ya la hay. Omitido sin reposiciones.
   */
  reposiciones?: ReposicionMiPedido[];
}

export interface ReposicionMiPedido {
  id: string;
  tipo: "defecto" | "faltante" | "distinto" | "paquete_perdido";
  repuesta_en: string;
  guia: string | null;
  paqueteria: Enums["paqueteria"] | null;
  piezas: { producto_nombre: string; variante_desc: string | null; cantidad: number }[];
}

export interface DevolverExistenciaMiPedido {
  puede: boolean;
  devolver_hasta: string | null;
  entregada_en: string | null;
  item_ids: string[];
}

/** La llena 3d (`_mi_pedido_mixto`); en 3c siempre llega `null`. */
export interface MixtoAtrasado {
  costo_envio_extra: number;
  cargo: null | { monto: number; vence_en: string | null; estado: Enums["estado_pago"] };
}

export interface MiPedido {
  numero: string;
  estado: EstadoPedido;
  paso: PasoMiPedido;
  tipo: TipoMiPedido;
  metodo_pago: Enums["metodo_pago"] | null;
  creado_en: string;
  linea: EventoLinea[];
  renglones: RenglonMiPedido[];
  totales: TotalesMiPedido;
  pago: PagoMiPedido | null;
  /** Solo si `pago.puede_subir`. */
  datos_bancarios: DatosBancarios | null;
  envio: EnvioMiPedido;
  cancelacion: CancelacionMiPedido | null;
  compensaciones: CompensacionMiPedido[];
  cancelar: CancelarMiPedido;
  mixto_atrasado: MixtoAtrasado | null;
  /**
   * `publicado_en` no viene de `mi_pedido`: lo agrega `leerMiPedido` con
   * `obtenerTerminos(version)` (B2 T10, A/H14). Opcional para los literales de prueba.
   */
  terminos: { version: string | null; aceptados_en: string | null; publicado_en?: string | null };
  /** Regla que se aplicaría si no liquida (A.3; misma lógica que `_regla_no_liquidada_efectiva` de 3f). «Mi pedido» dice «o pierdes tu anticipo» solo con 'retener'. Opcional para los literales de prueba. */
  regla_no_liquidada?: "retener" | "saldo_a_favor";
  /**
   * B7-bis T1 (4; borrador legal §3.6 aviso 4, T&C 6.9): la preventa que se canceló por no liquidarse,
   * mientras siga así (sin la reversa de la pena). `regla` es la que se APLICÓ (la del aviso del
   * vencimiento); `productos`, `adelantado` y `minimo` cuentan solo las preventas que se cayeron.
   * Opcional para los literales de prueba.
   */
  preventa_vencida?: PreventaVencidaMiPedido | null;
  contacto: {
    correo_enmascarado: string | null;
    telefono_ultimos4: string | null;
    horario: string | null;
  };
  por_sesion: boolean;
}

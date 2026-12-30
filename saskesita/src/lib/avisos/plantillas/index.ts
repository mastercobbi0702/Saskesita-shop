import type { Plantilla } from "./componer";
import * as avisame from "./avisame";
import * as dinero from "./dinero";
import * as estado from "./estado";
import * as mensajes from "./mensajes";
import * as pago from "./pago";
import * as preventa from "./preventa";
import * as seguridad from "./seguridad";
import * as tienda from "./tienda";

/** Los tipos de `avisos.tipo` (§3.6 del mapa de la fase 3, más avisame_disponible de la fase 4). */
export const TIPOS_AVISO = [
  "pedido_recibido", "recordatorio_pago", "comprobante_recibido", "comprobante_tardio_recibido",
  "comprobante_rechazado", "pago_de_mas", "plazo_extendido", "entregado_contra_entrega", "cancelado_plazo",
  "apartado", "pago_verificado", "preventa_liquidada", "pago_recibido_contra_entrega", "pedido_reactivado",
  "preparando", "enviado", "guia_actualizada", "en_camino", "entregado", "cancelado",
  "enlace_pedido", "acceso_recuperado", "enlaces_revocados", "correo_corregido", "envio_corregido",
  "preventa_llego", "preventa_llego_pagada", "preventa_vencida", "preventa_vencida_envio",
  "envio_extra_pendiente", "existencia_enviada", "compensacion_ofrecida",
  "cancelaste_tu_compra", "devolucion_solicitada", "devolucion_recibida",
  // B4 T6 (C/H3): el rechazo de una devolución o reclamación, con su motivo (0048 §4.4).
  "devolucion_rechazada",
  // B4-bis T18 (T&C 7.3): la pieza que se repone por una reclamación (0048 §13).
  "reposicion_enviada",
  "reembolso_registrado", "reembolso_transferido", "reembolso_devuelto", "credito_emitido",
  "compensacion_recordatorio", "recordatorio_liquidar", "gracia_liquidar", "mixto_atrasado", "saldo_por_vencer",
  "tienda_pedido_nuevo", "tienda_comprobante", "tienda_pago_tardio", "tienda_reembolso_por_transferir",
  "tienda_cancelacion_clienta", "tienda_resumen", "prueba",
  "avisame_disponible",
  // Fase 5 (cambiar_fecha_estimada)
  "preventa_nueva_fecha",
  // Chat (0053)
  "tienda_mensaje_nuevo", "te_contestamos",
] as const;
export type TipoAviso = (typeof TIPOS_AVISO)[number];

/** Una plantilla por tipo: `satisfies` falla en tsc si falta alguna. */
export const PLANTILLAS = {
  ...pago,
  ...estado,
  ...preventa,
  ...dinero,
  ...seguridad,
  ...tienda,
  ...avisame,
  ...mensajes,
} satisfies Record<TipoAviso, Plantilla>;

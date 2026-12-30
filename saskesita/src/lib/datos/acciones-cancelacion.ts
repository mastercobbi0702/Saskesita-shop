"use server";

import { updateTag } from "next/cache";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/** Nulo en un argumento que los tipos generados piden como texto: la base pone el valor (B7-quater T1). */
const NULO = null as unknown as string;

/**
 * Cancelaciones desde el panel (spec §3.6, A.2 y A.5 COH-21).
 * - `cancelarPedidoAction` → `cancelar_pedido_panel` (3b): libera la reserva y,
 *   con pagos aprobados, crea la compensación según el destino. «Reembolso» y
 *   «Saldo a favor» exigen la constancia de lo que la clienta eligió; sin ella
 *   solo queda «Ofrecerle elegir» (LFPC 92). Desde B4 T3 (C/H17, D9) la causa
 *   es un código cerrado: al correo llega una etiqueta fija y la nota interna
 *   solo queda en la bitácora. En camino, solo la administradora y siempre
 *   con la constancia.
 * - `registrarCancelacionClientaAction` → `cancelar_por_clienta_panel` (3e): la
 *   clienta avisó por WhatsApp o correo («Cancelar mi compra», L1).
 * - `cancelarSoloPreventaAction` → `cancelar_solo_preventa_panel` (B5-bis T14,
 *   T&C 8.1–8.3 y 7.4): la clienta pidió cancelar solo la preventa con lo de
 *   existencia ya fuera, el saldo aprobado o el paquete de vuelta; con el
 *   comprobante del saldo en revisión registra lo que llegó (`recibido`).
 *
 * B7-quater T1 ([7] y [8]): lo que la dueña deja vacío («vacía = hoy»: la fecha de la constancia y la de
 * la transferencia; «vacío = ahora»: cuándo avisó la clienta) se manda NULO y lo pone la base, con su
 * reloj: `v_hoy` de la tienda (America/Mexico_City) y `now()`. Ni el navegador (una computadora
 * adelantada mandaba «mañana» o una hora futura y la base respondía «Falta la constancia» o
 * AVISO_FUTURO) ni el servidor de Next (unos segundos delante de la base justo después de la medianoche
 * de la tienda, B7-ter T2 [6]).
 */

export type DestinoCancelacion = "ofrecer_eleccion" | "reembolso" | "credito" | "fuera_del_sitio";
/**
 * Causas cerradas (T&C 9.1, 7.3 y 7.4). Antes del envío: `danada_antes_envio` y
 * `error_inventario`; en camino: `paquete_perdido` y `paquete_regreso`. La del
 * proveedor va por la zona Preventa.
 */
export type CausaCancelacion = "danada_antes_envio" | "error_inventario" | "paquete_perdido" | "paquete_regreso";
/**
 * P6 (diseño 17.2): «chat:<id>» es un mensaje de la clienta en la tienda web; la base toma su hora
 * (`mensajes.creado_en`) y con él la fecha y el teléfono van vacíos.
 */
export type MedioConstancia = "whatsapp" | "correo" | `chat:${number}`;
/** `{medio, fecha, telefono_coincide, nota}` de COH-21; CLABE en reembolso y referencia fuera del sitio. */
export type Constancia = {
  medio: MedioConstancia;
  /** «AAAA-MM-DD»; vacía = hoy en la tienda (se manda nula y la pone la base). */
  fecha: string;
  telefono_coincide: boolean;
  nota: string;
  clabe?: string;
  titular?: string;
  banco?: string;
  referencia?: string;
};

export async function cancelarPedidoAction(e: {
  pedidoId: string;
  causa: CausaCancelacion;
  /** No le llega a la clienta: solo queda en la bitácora del pedido. */
  notaInterna?: string;
  destino: DestinoCancelacion;
  constancia: Constancia | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_pedido_panel", {
      p_pedido_id: e.pedidoId,
      p_motivo: e.causa,
      p_destino: e.destino,
      p_constancia: e.constancia ? { ...e.constancia, fecha: e.constancia.fecha || null } : undefined,
      p_nota_interna: e.notaInterna?.trim() || undefined,
    }),
  );
  if (r.ok) {
    // La cancelación libera stock → refrescamos la disponibilidad del catálogo.
    updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

export async function registrarCancelacionClientaAction(e: {
  pedidoId: string;
  origen: MedioConstancia;
  /** ISO; nulo = ahora (lo pone la base). */
  avisadoEn: string | null;
  telefonoCoincide: boolean;
  nota: string;
  itemIds: string[] | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_por_clienta_panel", {
      p_pedido_id: e.pedidoId,
      p_origen: e.origen,
      p_avisado_en: e.avisadoEn ?? NULO,
      p_telefono_coincide: e.telefonoCoincide,
      p_nota: e.nota.trim(),
      p_item_ids: e.itemIds ?? undefined,
    }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

export async function cancelarSoloPreventaAction(e: {
  pedidoId: string;
  origen: MedioConstancia;
  /** ISO; nulo = ahora (lo pone la base). */
  avisadoEn: string | null;
  telefonoCoincide: boolean;
  nota: string;
  /**
   * Solo con el comprobante del saldo en revisión: lo que llegó por la transferencia. `fechaTransferencia`
   * vacía = hoy en la tienda (se manda nula y la pone la base).
   */
  recibido?: { monto: number; fechaTransferencia: string; referencia?: string } | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_solo_preventa_panel", {
      p_pedido_id: e.pedidoId,
      p_origen: e.origen,
      p_avisado_en: e.avisadoEn ?? NULO,
      p_telefono_coincide: e.telefonoCoincide,
      p_nota: e.nota.trim(),
      p_monto_recibido: e.recibido?.monto,
      p_fecha_transferencia: e.recibido ? e.recibido.fechaTransferencia || NULO : undefined,
      p_referencia: e.recibido?.referencia?.trim() || undefined,
    }),
  );
  if (r.ok) {
    updateTag("productos");
    avisarDespues(e.pedidoId);
  }
  return r;
}

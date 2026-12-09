"use server";

import { revalidateTag } from "next/cache";
import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Cancelaciones desde el panel (spec §3.6, A.2 y A.5 COH-21).
 * - `cancelarPedidoAction` → `cancelar_pedido_panel` (3b): libera la reserva y,
 *   con pagos aprobados, crea la compensación según el destino. «Reembolso» y
 *   «Saldo a favor» exigen la constancia de lo que la clienta eligió; sin ella
 *   solo queda «Ofrecerle elegir» (LFPC 92).
 * - `registrarCancelacionClientaAction` → `cancelar_por_clienta_panel` (3e): la
 *   clienta avisó por WhatsApp o correo («Cancelar mi compra», L1).
 */

export type DestinoCancelacion = "ofrecer_eleccion" | "reembolso" | "credito" | "fuera_del_sitio";
export type MedioConstancia = "whatsapp" | "correo";
/** `{medio, fecha, telefono_coincide, nota}` de COH-21; CLABE en reembolso y referencia fuera del sitio. */
export type Constancia = {
  medio: MedioConstancia;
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
  motivo: string;
  destino: DestinoCancelacion;
  constancia: Constancia | null;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_pedido_panel", {
      p_pedido_id: e.pedidoId,
      p_motivo: e.motivo.trim(),
      p_destino: e.destino,
      p_constancia: e.constancia ?? undefined,
    }),
  );
  if (r.ok) {
    // La cancelación libera stock → refrescamos la disponibilidad del catálogo.
    revalidateTag("productos", "max");
    avisarDespues(e.pedidoId);
  }
  return r;
}

export async function registrarCancelacionClientaAction(e: {
  pedidoId: string;
  origen: MedioConstancia;
  avisadoEn: string;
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
      p_avisado_en: e.avisadoEn,
      p_telefono_coincide: e.telefonoCoincide,
      p_nota: e.nota.trim(),
      p_item_ids: e.itemIds ?? undefined,
    }),
  );
  if (r.ok) {
    revalidateTag("productos", "max");
    avisarDespues(e.pedidoId);
  }
  return r;
}

"use server";

import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Enlace privado y correo del pedido desde el panel (spec §8.4; RPC de 3c).
 * Con la tienda nueva apagada, el aviso nace descartado («inactivo»).
 */

export async function reenviarEnlaceAction(pedidoId: string, revocar: boolean): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("reenviar_enlace_pedido", { p_pedido_id: pedidoId, p_revocar: revocar }),
  );
  if (r.ok) avisarDespues(pedidoId);
  return r;
}

/** «Corregir correo» (solo administradora): revoca enlaces, avisa al anterior y manda uno nuevo. */
export async function corregirCorreoAction(pedidoId: string, email: string, motivo: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("corregir_correo_pedido", {
      p_pedido_id: pedidoId,
      p_email: email.trim(),
      p_motivo: motivo.trim(),
    }),
  );
  if (r.ok) avisarDespues(pedidoId);
  return r;
}

/** «Marcar rebotado»: el aviso salió pero no llegó (cuenta para la pena de A.3). */
export async function marcarAvisoRebotadoAction(avisoId: number, nota: string): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  return resolverRpc(
    await supabase.rpc("marcar_aviso_rebotado", { p_aviso_id: avisoId, p_nota: nota.trim() }),
  );
}

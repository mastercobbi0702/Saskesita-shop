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

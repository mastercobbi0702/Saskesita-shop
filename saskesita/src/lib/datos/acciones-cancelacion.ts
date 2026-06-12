"use server";

import { revalidateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/**
 * Server Action para cancelar un pedido (admin).
 *
 * Envuelve la RPC `cancelar_pedido` (0014), que valida `es_admin()`, REPONE el
 * stock que se hubiera descontado (movimiento inverso con lock) y deja el
 * pedido en `cancelado`. Como repone stock, invalidamos el caché del catálogo.
 */

export type ResultadoAccion =
  | { ok: true }
  | { ok: false; error: string };

export async function cancelarPedidoAction(
  pedidoId: string,
  motivo: string,
): Promise<ResultadoAccion> {
  const supabase = await createClient();

  const { error } = await supabase.rpc("cancelar_pedido", {
    p_pedido_id: pedidoId,
    p_motivo: motivo,
  });
  if (error) {
    return { ok: false, error: "No se pudo cancelar el pedido." };
  }

  // La cancelación repone stock → refrescamos la disponibilidad del catálogo.
  revalidateTag("productos", "max");
  return { ok: true };
}

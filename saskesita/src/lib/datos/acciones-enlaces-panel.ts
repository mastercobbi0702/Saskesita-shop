"use server";

import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { mensajeEntregaPanel, revisarEntrega, type DatosEntrega } from "@/lib/panel/correccion-envio";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Enlace privado, correo y datos de entrega del pedido desde el panel (spec §8.4; RPC de 3c y
 * Parte 2, 0052). Con la tienda nueva apagada, el aviso nace descartado («inactivo»).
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

/**
 * «Corregir» en «Dirección de envío» (Parte 2, 0052; solo administradora: la BD lo exige). Revisa antes
 * lo que no depende del método de pago; lo de contra entrega (CP de Acapulco, punto y teléfono) lo
 * revisa la BD con el método real. Los errores salen con el texto del panel.
 */
export async function corregirEnvioAction(
  pedidoId: string,
  datos: DatosEntrega,
  motivo: string,
): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const revisado = revisarEntrega(datos, motivo, null);
  if (!revisado.ok) return { ok: false, codigo: revisado.codigo, error: mensajeEntregaPanel(revisado.codigo) };
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("corregir_envio_pedido", {
      p_pedido_id: pedidoId,
      p_datos: revisado.datos,
      p_motivo: revisado.motivo,
    }),
  );
  if (!r.ok) return { ...r, error: mensajeEntregaPanel(r.codigo) };
  avisarDespues(pedidoId);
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

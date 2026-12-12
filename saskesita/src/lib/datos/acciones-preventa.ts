"use server";

import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { revalidateTag } from "next/cache";
import type { Paqueteria } from "@/types/database";
import type { MedioConstancia } from "./acciones-cancelacion";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions de las preventas del panel. Envuelven RPC de 3d que revisan el
 * rol en la BD y encolan sus avisos (ninguna manda correo directo, spec §3.8).
 * Se fueron «marcar preventa lista» (con su correo directo y su botón: «Registrar
 * llegada» por renglón la sustituye) y el pago del saldo de la clienta (ya no
 * liquida en la tienda web).
 */

/**
 * «Ya le avisé por WhatsApp» (spec §3.6): fija el plazo de 7 días de un saldo
 * que esperaba aviso y encola `preventa_llego` (sin el correo no hay pena, A.3).
 */
export async function iniciarPlazoLiquidacionAction(
  pagoId: string,
  pedidoId: string,
): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(await supabase.rpc("iniciar_plazo_liquidacion", { p_pago_id: pagoId }));
  if (r.ok) avisarDespues(pedidoId);
  return r;
}

/**
 * «Registrar llegada» por renglón (spec §8.4, §3.6): aparta las piezas sin
 * arrancar el plazo; si ya llegó todo lo activo, el pedido pasa a «lista».
 */
export async function registrarLlegadaAction(pedidoId: string, itemIds: string[]): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("registrar_llegada", { p_pedido_id: pedidoId, p_item_ids: itemIds }),
  );
  if (r.ok) {
    revalidateTag("productos", "max");
    avisarDespues(pedidoId);
  }
  return r;
}

/** «Cancelar preventa (proveedor / retraso)» (solo administradora; §9.5). */
export async function cancelarPreventaAction(e: {
  pedidoId: string;
  itemIds: string[];
  causa: "proveedor" | "retraso";
  motivo: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("cancelar_preventa_renglones", {
      p_pedido_id: e.pedidoId,
      p_item_ids: e.itemIds,
      p_causa: e.causa,
      p_motivo: e.motivo.trim(),
    }),
  );
  if (r.ok) {
    revalidateTag("productos", "max");
    avisarDespues(e.pedidoId);
  }
  return r;
}

/**
 * La clienta pidió que le enviemos ya lo de existencia de un carrito mixto
 * atrasado (A.1.1, decisión 7: ella paga ese envío extra).
 */
export async function registrarPedidoExistenciaAction(e: {
  pedidoId: string;
  origen: MedioConstancia;
  avisadoEn: string;
  nota: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("enviar_existencia_mixto", {
      p_pedido_id: e.pedidoId,
      p_origen: e.origen,
      p_avisado_en: e.avisadoEn,
      p_nota: e.nota.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

/** «Enviar lo de existencia»: guía del primer paquete; encola `existencia_enviada`. */
export async function enviarLoDeExistenciaAction(e: {
  pedidoId: string;
  paqueteria: Paqueteria;
  guia: string;
}): Promise<ResultadoPanel> {
  await exigirMismoOrigen();
  const supabase = await createClient();
  const r = resolverRpc(
    await supabase.rpc("enviar_lo_de_existencia", {
      p_pedido_id: e.pedidoId,
      p_paqueteria: e.paqueteria,
      p_guia: e.guia.trim(),
    }),
  );
  if (r.ok) avisarDespues(e.pedidoId);
  return r;
}

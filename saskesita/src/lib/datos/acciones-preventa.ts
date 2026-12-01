"use server";

import { exigirMismoOrigen } from "@/lib/seguridad/origen";
import { createClient } from "@/lib/supabase/server";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoPreventaLista } from "@/lib/correo/plantillas";
import { avisarDespues, resolverRpc, type ResultadoPanel } from "./resultado-panel";

/**
 * Server Actions de las preventas del panel. Envuelven RPC que revisan el rol en
 * la BD. `marcarPreventaListaAction` (con su correo directo) se va en la Tarea 12
 * de 3i, junto con el botón viejo del detalle; `crearPagoSaldoAction` se borró
 * porque la clienta ya no liquida desde la tienda web (el saldo lo cobra el panel).
 */

export type ResultadoAccion = { ok: true } | { ok: false; error: string };

/** 0036 (3d): «marcar lista» registra la llegada y aparta la pieza contra el inventario. */
const MENSAJES_LLEGADA: Record<string, string> = {
  SIN_STOCK_PREVENTA:
    "Primero registra en el inventario las piezas que llegaron: no alcanzan para apartar esta preventa.",
  ANTICIPO_NO_VERIFICADO: "Primero verifica el anticipo de este pedido.",
  ROL_INSUFICIENTE: "Tu rol no puede registrar la llegada de una preventa.",
};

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
 * (Admin) Marca una preventa como lista para liquidar: la pieza llegó. Al
 * lograrlo, avisa al cliente por correo (best-effort) para que liquide el saldo.
 */
export async function marcarPreventaListaAction(
  pedidoId: string,
): Promise<ResultadoAccion> {
  const supabase = await createClient();

  const { error } = await supabase.rpc("marcar_preventa_lista", {
    p_pedido_id: pedidoId,
  });
  if (error) {
    return {
      ok: false,
      error: MENSAJES_LLEGADA[error.message] ?? "No se pudo marcar la preventa como lista.",
    };
  }

  // Aviso por correo "tu preventa llegó, liquida el saldo" (no rompe el flujo).
  try {
    if (correoActivo()) {
      const { data } = await supabase
        .from("pedidos")
        .select("numero, email, pedido_items(saldo_monto, es_preventa)")
        .eq("id", pedidoId)
        .maybeSingle<{
          numero: string;
          email: string;
          pedido_items: { saldo_monto: number; es_preventa: boolean }[];
        }>();
      if (data?.email) {
        const saldo = (data.pedido_items ?? [])
          .filter((it) => it.es_preventa)
          .reduce((acc, it) => acc + (it.saldo_monto ?? 0), 0);
        const { asunto, html } = correoPreventaLista(data.numero, saldo);
        await enviarCorreo({ para: data.email, asunto, html });
      }
    }
  } catch {
    /* el correo es opcional */
  }

  return { ok: true };
}

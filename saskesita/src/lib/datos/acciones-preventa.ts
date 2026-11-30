"use server";

import { createClient } from "@/lib/supabase/server";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoPreventaLista } from "@/lib/correo/plantillas";

/**
 * Server Actions de la liquidación de preventas.
 *
 * Envuelven RPCs SECURITY DEFINER de 0014 (`marcar_preventa_lista`,
 * `crear_pago_saldo_preventa`) que validan permisos del lado del servidor
 * (`es_admin()` / pertenencia del pedido al cliente con sesión). Aquí solo se
 * traduce el error a un mensaje amable y se devuelve un resultado tipado.
 */

export type ResultadoAccion = { ok: true } | { ok: false; error: string };

/** 0036 (3d): «marcar lista» registra la llegada y aparta la pieza contra el inventario. */
const MENSAJES_LLEGADA: Record<string, string> = {
  SIN_STOCK_PREVENTA:
    "Primero registra en el inventario las piezas que llegaron: no alcanzan para apartar esta preventa.",
  ANTICIPO_NO_VERIFICADO: "Primero verifica el anticipo de este pedido.",
  ROL_INSUFICIENTE: "Tu rol no puede registrar la llegada de una preventa.",
};

export type ResultadoPagoSaldo =
  | { ok: true; pagoId: string; monto: number }
  | { ok: false; error: string };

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

/**
 * (Cliente con sesión) Genera el pago del saldo de su preventa. La RPC valida
 * que el pedido sea suyo, esté en `preventa_anticipo` y lista para liquidar; es
 * idempotente (si ya existe un pago de saldo pendiente, lo devuelve).
 */
export async function crearPagoSaldoAction(
  pedidoId: string,
): Promise<ResultadoPagoSaldo> {
  const supabase = await createClient();

  const { data, error } = await supabase.rpc("crear_pago_saldo_preventa", {
    p_pedido_id: pedidoId,
  });
  if (error || !data) {
    return { ok: false, error: "No se pudo generar el pago del saldo." };
  }

  const res = data as { ok: boolean; pago_id: string; monto: number };
  return { ok: true, pagoId: res.pago_id, monto: res.monto };
}

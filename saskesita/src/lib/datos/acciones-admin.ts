"use server";

import { revalidateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoPagoConfirmado } from "@/lib/correo/plantillas";

/**
 * Server Actions del panel de administración.
 *
 * Envuelven RPCs SECURITY DEFINER (`validar_pago`, `ajustar_inventario`) que
 * validan `es_admin()` del lado del servidor. Aquí solo se traduce el error a
 * un mensaje amable y se devuelve un resultado tipado para el cliente.
 */

export type ResultadoAccion = { ok: true } | { ok: false; error: string };

export type ResultadoAjuste =
  | { ok: true; stock: number }
  | { ok: false; error: string };

/** Motivos válidos para un ajuste manual de inventario (enum `motivo_movimiento`). */
export type MotivoAjuste = "reabasto" | "merma" | "ajuste";

/** Traduce los errores de negocio de validar_pago/validar_pago_saldo (0034). */
const MENSAJES_VALIDAR_PAGO: Record<string, string> = {
  NO_AUTORIZADO: "No tienes permiso para validar pagos.",
  PAGO_RECHAZADO_NO_APROBABLE:
    "Este pago ya fue rechazado; no se puede aprobar. Crea un pedido nuevo si fue un error.",
  PEDIDO_ESTADO_NO_VALIDABLE:
    "El pedido no está en un estado que permita validar este pago.",
  PAGO_APROBADO_NO_RECHAZABLE:
    "Este pago ya fue aprobado; para devolverlo usa el reembolso, no el rechazo.",
  SIN_STOCK: "Ya no hay inventario suficiente para surtir este pedido.",
  // 0036 (trg_pagos_guarda): mientras llega el panel nuevo de comprobantes (3i).
  PAGO_SIN_COMPROBANTE:
    "Este pago todavía no tiene comprobante. Pídele a la clienta que lo suba desde su pedido y vuelve a intentarlo.",
  RECHAZO_SOLO_POR_COMPROBANTE:
    "Por ahora no se puede rechazar desde aquí: el pedido sigue en revisión. Escríbele a la clienta; el rechazo con motivo llega con la nueva pantalla de comprobantes.",
};

/**
 * Aprueba o rechaza un pago. Al aprobar, la RPC correspondiente descuenta
 * inventario y marca el pedido; no se debe duplicar esa lógica aquí.
 *
 * Distingue dos tipos de pago según `concepto`:
 *   - `'saldo'`  → liquidación de una preventa: llama `validar_pago_saldo`, que
 *     descuenta el inventario de los renglones de PREVENTA y deja el pedido en
 *     `pagado`.
 *   - resto      → pago normal/anticipo: llama `validar_pago` (transferencias
 *     manuales), que descuenta los renglones que NO son preventa.
 */
export async function validarPagoAction(
  pagoId: string,
  aprobar: boolean,
): Promise<ResultadoAccion> {
  const supabase = await createClient();

  // Leemos `tipo` y `concepto` para decidir la RPC correcta.
  const { data: pago } = await supabase
    .from("pagos")
    .select("tipo, concepto")
    .eq("id", pagoId)
    .maybeSingle<{ tipo: string; concepto: string }>();
  if (!pago) return { ok: false, error: "No se encontró el pago." };

  const esSaldo = pago.concepto === "saldo";

  // Defensa en profundidad: los pagos que NO son de saldo solo se aprueban aquí
  // si son transferencia manual. Los de Mercado Pago los confirma el webhook y
  // los de contra entrega se confirman al entregar; aprobarlos aquí descontaría
  // stock antes de cobrar. Los pagos de saldo se generan siempre como
  // transferencia manual, así que esta guarda no les estorba.
  if (!esSaldo && pago.tipo !== "transferencia_manual") {
    return {
      ok: false,
      error:
        "Este pago no es transferencia manual; se confirma automáticamente.",
    };
  }

  // El pago de saldo de preventa usa su propia RPC (descuenta renglones preventa).
  const { data, error } = esSaldo
    ? await supabase.rpc("validar_pago_saldo", { p_pago_id: pagoId, aprobar })
    : await supabase.rpc("validar_pago", { p_pago_id: pagoId, aprobar });
  if (error) {
    const codigo = (error.message ?? "").match(/[A-Z_]{4,}/)?.[0] ?? "";
    return { ok: false, error: MENSAJES_VALIDAR_PAGO[codigo] ?? "No se pudo procesar el pago." };
  }

  // 0034: el pago entró pero el pedido estaba cancelado y ya no se puede surtir
  // (sin stock, o su crédito ya se devolvió). Quedó marcado requiere_reembolso.
  // Leemos la BANDERA del pedido (no solo el retorno de la RPC): así un SEGUNDO
  // clic —que ve el pago ya 'aprobado' y devuelve ya_aprobado:true— tampoco
  // reporta éxito ni envía el correo de "pago confirmado", ocultando el reembolso.
  const { data: infoPedido } = await supabase
    .from("pagos")
    .select("pedidos(numero, email, requiere_reembolso)")
    .eq("id", pagoId)
    .maybeSingle();
  const pedido = (
    infoPedido as {
      pedidos: {
        numero: string;
        email: string;
        requiere_reembolso: boolean;
      } | null;
    } | null
  )?.pedidos;

  if (
    (data as { requiere_reembolso?: boolean } | null)?.requiere_reembolso ||
    pedido?.requiere_reembolso
  ) {
    revalidateTag("productos", "max");
    return {
      ok: false,
      error:
        "El pago se registró, pero el pedido ya estaba cancelado y no se puede surtir. Reembólsalo manualmente.",
    };
  }

  // Al aprobar, avisar al cliente por correo (best-effort). Se omite si la RPC
  // devolvió `ya_aprobado` (segundo clic / reintento idempotente): el pago ya
  // estaba aprobado y el correo ya se envió, no hay que duplicarlo.
  const yaAprobado = (data as { ya_aprobado?: boolean } | null)?.ya_aprobado;
  if (aprobar && !yaAprobado) {
    try {
      if (correoActivo() && pedido?.email) {
        const { asunto, html } = correoPagoConfirmado(pedido.numero);
        await enviarCorreo({ para: pedido.email, asunto, html });
      }
    } catch {
      /* el correo es opcional */
    }
  }

  // Aprobar un pago descuenta inventario → refrescamos el stock del catálogo.
  if (aprobar) revalidateTag("productos", "max");
  return { ok: true };
}

/** Traduce los códigos de `registrar_pago_efectivo` a mensajes para la dueña. */
const MENSAJES_COBRO_EFECTIVO: Record<string, string> = {
  PEDIDO_CANCELADO: "Este pedido ya estaba cancelado; no se puede cobrar.",
  METODO_NO_ES_EFECTIVO: "Este pedido no es de pago contra entrega.",
  PREVENTA_SIN_CONTRA_ENTREGA: "Las preventas se pagan por transferencia.",
  ESTADO_NO_COBRABLE: "Este pedido no está pendiente de pago.",
  SIN_STOCK:
    "No hay inventario suficiente para cerrar la venta. Revisa el stock del producto.",
  NO_AUTORIZADO: "No tienes permiso para registrar cobros.",
  PEDIDO_INEXISTENTE: "No se encontró el pedido.",
};

/**
 * Botón "Pagado" de un pedido contra entrega: registra el cobro en efectivo.
 * La RPC `registrar_pago_efectivo` (0033) aprueba el pago, convierte la reserva
 * en venta y pasa el pedido a `pagado`; desde ahí sigue el flujo normal y el
 * disparador de la 0031 otorga los puntos. Es idempotente y nunca revive un
 * pedido cancelado. No se duplica esa lógica aquí.
 */
export async function registrarPagoEfectivoAction(
  pedidoId: string,
): Promise<ResultadoAccion> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("registrar_pago_efectivo", {
    p_pedido_id: pedidoId,
  });
  if (error) {
    const clave = Object.keys(MENSAJES_COBRO_EFECTIVO).find((k) =>
      error.message.includes(k),
    );
    return {
      ok: false,
      error: clave
        ? MENSAJES_COBRO_EFECTIVO[clave]
        : "No se pudo registrar el cobro.",
    };
  }

  // Si ya estaba pagado (doble clic), no hay nada nuevo que avisar ni refrescar.
  if ((data as { ya_pagado?: boolean } | null)?.ya_pagado) return { ok: true };

  // Recibo por correo para la clienta (best-effort, igual que una transferencia).
  try {
    if (correoActivo()) {
      const { data: pedido } = await supabase
        .from("pedidos")
        .select("numero, email")
        .eq("id", pedidoId)
        .maybeSingle<{ numero: string; email: string | null }>();
      if (pedido?.email) {
        const { asunto, html } = correoPagoConfirmado(pedido.numero);
        await enviarCorreo({ para: pedido.email, asunto, html });
      }
    }
  } catch {
    /* el correo es opcional */
  }

  // La venta descontó inventario → refrescamos el stock del catálogo.
  revalidateTag("productos", "max");
  return { ok: true };
}

/**
 * Ajusta el stock de una variante en `delta` (positivo o negativo) y registra
 * el movimiento. `motivo` debe pertenecer al enum (`reabasto`/`merma`/`ajuste`).
 */
export async function ajustarInventarioAction(
  varianteId: string,
  delta: number,
  motivo: MotivoAjuste = "ajuste",
  nota?: string,
): Promise<ResultadoAjuste> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ajustar_inventario", {
    p_variante_id: varianteId,
    p_delta: delta,
    p_motivo: motivo,
    p_nota: nota ?? undefined,
  });
  if (error) {
    return { ok: false, error: "No se pudo ajustar el inventario." };
  }
  // El ajuste cambia el stock visible en la tienda; invalidamos su caché.
  revalidateTag("productos", "max");
  return { ok: true, stock: (data as { stock_actual: number }).stock_actual };
}

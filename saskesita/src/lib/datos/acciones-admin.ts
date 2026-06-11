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

export type ResultadoAccion =
  | { ok: true }
  | { ok: false; error: string };

export type ResultadoAjuste =
  | { ok: true; stock: number }
  | { ok: false; error: string };

/** Motivos válidos para un ajuste manual de inventario (enum `motivo_movimiento`). */
export type MotivoAjuste = "reabasto" | "merma" | "ajuste";

/**
 * Aprueba o rechaza un pago. Al aprobar, la RPC `validar_pago` ya descuenta
 * inventario de los renglones que no son preventa y marca el pedido; no se
 * debe duplicar esa lógica aquí.
 */
export async function validarPagoAction(
  pagoId: string,
  aprobar: boolean,
): Promise<ResultadoAccion> {
  const supabase = await createClient();

  // Defensa en profundidad: desde esta bandeja SOLO se aprueban/rechazan
  // transferencias manuales. Los pagos de Mercado Pago los confirma el webhook
  // y los de contra entrega se confirman al entregar; aprobarlos aquí
  // descontaría stock antes de cobrar.
  const { data: pago } = await supabase
    .from("pagos")
    .select("tipo")
    .eq("id", pagoId)
    .maybeSingle<{ tipo: string }>();
  if (!pago) return { ok: false, error: "No se encontró el pago." };
  if (pago.tipo !== "transferencia_manual") {
    return {
      ok: false,
      error:
        "Este pago no es transferencia manual; se confirma automáticamente.",
    };
  }

  const { error } = await supabase.rpc("validar_pago", {
    p_pago_id: pagoId,
    aprobar,
  });
  if (error) return { ok: false, error: "No se pudo procesar el pago." };

  // Al aprobar, avisar al cliente por correo (best-effort).
  if (aprobar) {
    try {
      if (correoActivo()) {
        const { data } = await supabase
          .from("pagos")
          .select("pedidos(numero, email)")
          .eq("id", pagoId)
          .maybeSingle();
        const pedido = (data as { pedidos: { numero: string; email: string } | null } | null)?.pedidos;
        if (pedido?.email) {
          const { asunto, html } = correoPagoConfirmado(pedido.numero);
          await enviarCorreo({ para: pedido.email, asunto, html });
        }
      }
    } catch {
      /* el correo es opcional */
    }
  }

  // Aprobar un pago descuenta inventario → refrescamos el stock del catálogo.
  if (aprobar) revalidateTag("productos", "max");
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
    p_nota: nota ?? null,
  });
  if (error) {
    return { ok: false, error: "No se pudo ajustar el inventario." };
  }
  // El ajuste cambia el stock visible en la tienda; invalidamos su caché.
  revalidateTag("productos", "max");
  return { ok: true, stock: (data as { stock_actual: number }).stock_actual };
}

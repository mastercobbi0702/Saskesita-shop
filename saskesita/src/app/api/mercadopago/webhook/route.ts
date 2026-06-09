import type { NextRequest } from "next/server";
import { verificarPago } from "@/lib/pagos/mercadopago";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Webhook de Mercado Pago. MP lo llama (server-to-server) cuando cambia un pago.
 * Verificamos el pago contra la API de MP y, si está aprobado, marcamos el
 * pedido como pagado mediante `confirmar_pago_externo` (requiere service_role).
 *
 * Siempre respondemos 200 para que MP no reintente en bucle. En local (sin URL
 * pública) MP no puede alcanzar esta ruta; en ese caso el pago se valida desde
 * el panel. Requiere `MERCADOPAGO_ACCESS_TOKEN` y `SUPABASE_SERVICE_ROLE_KEY`.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const params = req.nextUrl.searchParams;

    const tipo =
      (body as { type?: string }).type ?? params.get("type") ?? params.get("topic");
    const paymentId =
      (body as { data?: { id?: string } }).data?.id ??
      params.get("data.id") ??
      params.get("id");

    if (tipo !== "payment" || !paymentId) {
      return new Response("ignored", { status: 200 });
    }

    const info = await verificarPago(String(paymentId));
    if (info?.aprobado && info.referencia) {
      const admin = crearClienteAdmin();
      if (admin) {
        await admin.rpc("confirmar_pago_externo", {
          p_numero: info.referencia,
          p_referencia: String(paymentId),
        });
      }
    }

    return new Response("ok", { status: 200 });
  } catch {
    return new Response("error", { status: 200 });
  }
}

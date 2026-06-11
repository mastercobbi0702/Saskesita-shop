import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { verificarPago } from "@/lib/pagos/mercadopago";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Webhook de Mercado Pago. MP lo llama (server-to-server) cuando cambia un pago.
 * Antes de procesar verificamos la FIRMA de la notificación (HMAC-SHA256 sobre
 * las cabeceras `x-signature` + `x-request-id`) y luego re-verificamos el pago
 * contra la API de MP; si está aprobado marcamos el pedido como pagado mediante
 * `confirmar_pago_externo` (requiere service_role).
 *
 * Siempre respondemos 200 para que MP no reintente en bucle. En local (sin URL
 * pública) MP no puede alcanzar esta ruta; en ese caso el pago se valida desde
 * el panel. Requiere `MERCADOPAGO_ACCESS_TOKEN` y `SUPABASE_SERVICE_ROLE_KEY`.
 */

/**
 * Valida la firma del webhook según el esquema oficial de Mercado Pago.
 *
 * `x-signature` viene como `ts=<unix>,v1=<hmac_hex>`. El manifest firmado es
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` y el HMAC se calcula con
 * SHA-256 usando `MERCADOPAGO_WEBHOOK_SECRET`. Comparamos contra `v1` en tiempo
 * constante.
 *
 * Si `MERCADOPAGO_WEBHOOK_SECRET` NO está definido devolvemos `true` (el flujo
 * de pagos aún no está en vivo) tras un `console.warn`. EN PRODUCCIÓN EL SECRETO
 * ES OBLIGATORIO: sin él no se puede garantizar que la notificación venga de MP.
 */
function firmaWebhookValida(req: NextRequest, dataId: string | null): boolean {
  const secreto = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (!secreto) {
    console.warn(
      "[mercadopago/webhook] MERCADOPAGO_WEBHOOK_SECRET no definido: se omite la verificación de firma. En producción es OBLIGATORIO.",
    );
    return true;
  }

  const cabeceraFirma = req.headers.get("x-signature");
  const requestId = req.headers.get("x-request-id");
  if (!cabeceraFirma || !requestId || !dataId) return false;

  // `x-signature` = "ts=<unix>,v1=<hmac_hex>"; extraemos ts y v1.
  let ts: string | null = null;
  let v1: string | null = null;
  for (const parte of cabeceraFirma.split(",")) {
    const [clave, valor] = parte.split("=").map((s) => s.trim());
    if (clave === "ts") ts = valor;
    else if (clave === "v1") v1 = valor;
  }
  if (!ts || !v1) return false;

  // MP recomienda usar el data.id en minúsculas dentro del manifest.
  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${ts};`;
  const esperado = crypto
    .createHmac("sha256", secreto)
    .update(manifest)
    .digest("hex");

  // Comparación en tiempo constante (ambos buffers deben tener igual longitud).
  const a = Buffer.from(esperado, "hex");
  const b = Buffer.from(v1, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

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

    // Verificación de firma ANTES de procesar: rechaza notificaciones no
    // firmadas por MP (responde 200 para no provocar reintentos infinitos).
    if (!firmaWebhookValida(req, paymentId ? String(paymentId) : null)) {
      return new Response("firma invalida", { status: 200 });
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

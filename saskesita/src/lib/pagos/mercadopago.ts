/**
 * Integración con Mercado Pago (Checkout Pro) vía API REST.
 * Todo está "apagado" si no hay `MERCADOPAGO_ACCESS_TOKEN`: en ese caso el
 * checkout sigue funcionando como hoy (registra el pedido y muestra
 * instrucciones). Cuando se configura el token (sandbox o producción), el
 * checkout redirige al pago de Mercado Pago.
 */

import { log } from "@/lib/log";

const BASE = "https://api.mercadopago.com";

/** ¿Está configurado Mercado Pago? */
export function mercadoPagoActivo(): boolean {
  return Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN);
}

interface DatosPreferencia {
  numero: string;
  descripcion: string;
  monto: number;
  email: string;
  /** URL base del sitio (origin) para construir los enlaces de retorno. */
  baseUrl: string;
}

/**
 * Crea una preferencia de Checkout Pro y devuelve el enlace al que redirigir
 * al comprador. Usa `sandbox_init_point` cuando el token es de prueba.
 */
export async function crearPreferencia(
  d: DatosPreferencia,
): Promise<{ url: string } | { error: string }> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return { error: "Mercado Pago no está configurado." };

  const destino = `${d.baseUrl}/confirmacion/${d.numero}`;

  const res = await fetch(`${BASE}/checkout/preferences`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      items: [
        {
          id: d.numero,
          title: d.descripcion,
          quantity: 1,
          unit_price: Number(d.monto.toFixed(2)),
          currency_id: "MXN",
        },
      ],
      payer: { email: d.email },
      external_reference: d.numero,
      back_urls: { success: destino, failure: destino, pending: destino },
      auto_return: "approved",
      notification_url: `${d.baseUrl}/api/mercadopago/webhook`,
    }),
  });

  if (!res.ok) {
    log("error", "mp.api.crearPreferencia", { status: res.status });
    return { error: "No se pudo iniciar el pago con Mercado Pago." };
  }

  const data = (await res.json()) as {
    init_point?: string;
    sandbox_init_point?: string;
  };
  // C-001: la API devuelve `sandbox_init_point` TAMBIÉN con credenciales de
  // producción (APP_USR-), así que elegir con `??` mandaría a compradores
  // reales al checkout de PRUEBAS. Decidimos por el prefijo del token: los de
  // producción empiezan con "APP_USR", los de prueba con "TEST".
  const esProduccion = token.startsWith("APP_USR");
  const url = esProduccion
    ? (data.init_point ?? data.sandbox_init_point)
    : (data.sandbox_init_point ?? data.init_point);
  if (!url) return { error: "Mercado Pago no devolvió el enlace de pago." };
  return { url };
}

/**
 * Verifica un pago contra la API de Mercado Pago (server-side, autoritativo).
 * Devuelve si está aprobado, la referencia externa (número de pedido) y, para
 * que el webhook pueda validar en profundidad, el importe cobrado
 * (`transaction_amount`) y la moneda (`currency_id`) tal como los reporta MP.
 */
export async function verificarPago(paymentId: string): Promise<{
  aprobado: boolean;
  /** Status crudo de MP: approved | refunded | charged_back | cancelled | … */
  estado: string | null;
  referencia: string | null;
  monto: number | null;
  /** Monto ya reembolsado (para distinguir reembolso parcial de total). */
  montoReembolsado: number | null;
  moneda: string | null;
} | null> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return null;

  const res = await fetch(`${BASE}/v1/payments/${paymentId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    log("error", "mp.api.verificarPago", { status: res.status });
    return null;
  }

  const p = (await res.json()) as {
    status?: string;
    external_reference?: string | null;
    transaction_amount?: number | null;
    transaction_amount_refunded?: number | null;
    currency_id?: string | null;
  };
  return {
    aprobado: p.status === "approved",
    estado: p.status ?? null,
    referencia: p.external_reference ?? null,
    monto:
      typeof p.transaction_amount === "number" ? p.transaction_amount : null,
    montoReembolsado:
      typeof p.transaction_amount_refunded === "number"
        ? p.transaction_amount_refunded
        : null,
    moneda: p.currency_id ?? null,
  };
}

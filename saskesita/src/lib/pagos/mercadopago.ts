/**
 * Integración con Mercado Pago (Checkout Pro) vía API REST.
 * Se ofrece solo con el token de la dueña (`MERCADOPAGO_ACCESS_TOKEN`) Y la
 * bandera `configuracion.mercadopago.activo` (mapa de la fase 3, H5 y §2.3). Su
 * encendido es aparte del de la fase 3 y lo hace la administradora en el panel.
 */

import { log } from "@/lib/log";

const BASE = "https://api.mercadopago.com";

/** ¿Se ofrece Mercado Pago? Token y bandera, los dos. */
export function mercadoPagoActivo(config: { mercadoPagoActivo: boolean }): boolean {
  return Boolean(process.env.MERCADOPAGO_ACCESS_TOKEN) && config.mercadoPagoActivo === true;
}

interface DatosPreferencia {
  numero: string;
  descripcion: string;
  monto: number;
  /** Correo del pedido; si falta, Mercado Pago lo pide en su página. */
  email: string | null;
  /** URL base del sitio (origin) para construir los enlaces de retorno. */
  baseUrl: string;
  /** `vence_en` del pago pendiente: el enlace caduca con el plazo (24 h). */
  venceEn: string | null;
}

/**
 * Crea una preferencia de Checkout Pro y devuelve el enlace al que redirigir
 * a la compradora. Regresa siempre a «Mi pedido» (`/pedido/<numero>`).
 */
export async function crearPreferencia(
  d: DatosPreferencia,
): Promise<{ url: string } | { error: string }> {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return { error: "Mercado Pago no está configurado." };

  const destino = `${d.baseUrl}/pedido/${encodeURIComponent(d.numero)}`;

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
      ...(d.email ? { payer: { email: d.email } } : {}),
      external_reference: d.numero,
      back_urls: { success: destino, failure: destino, pending: destino },
      auto_return: "approved",
      notification_url: `${d.baseUrl}/api/mercadopago/webhook`,
      // Decisión 9 y A.5: no hay OXXO ni pago en ventanilla o cajero.
      payment_methods: { excluded_payment_types: [{ id: "ticket" }, { id: "atm" }] },
      // Después de `vence_en`, liberar_reservas cancela el pedido: el enlace no debe cobrar ya.
      ...(d.venceEn
        ? { expires: true, expiration_date_to: new Date(d.venceEn).toISOString().replace("Z", "+00:00") }
        : {}),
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

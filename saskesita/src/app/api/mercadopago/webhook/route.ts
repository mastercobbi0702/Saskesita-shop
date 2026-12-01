import crypto from "node:crypto";
import type { NextRequest } from "next/server";
import { log } from "@/lib/log";
import { capturarError } from "@/lib/observabilidad";
import { verificarPago } from "@/lib/pagos/mercadopago";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoPagoConfirmado } from "@/lib/correo/plantillas";
import type { Json } from "@/types/supabase";

/** Cliente admin de Supabase (service_role). Lo que devuelve `crearClienteAdmin`. */
type ClienteAdmin = NonNullable<ReturnType<typeof crearClienteAdmin>>;

/**
 * Registra en la bitácora `mp_eventos_webhook` (PAY-02) el desenlace de una
 * notificación. Se escribe con service_role (omite RLS). NUNCA lanza: un fallo
 * de logging no debe romper la respuesta del webhook ni cambiar su código. Por
 * eso envolvemos el insert y solo lo dejamos asentado en el log de la app.
 */
async function registrarEvento(
  admin: ClienteAdmin,
  evento: {
    paymentId: string | null;
    tipo: string | null;
    referencia: string | null;
    resultado:
      | "confirmado"
      | "ignorado"
      | "firma_invalida"
      | "moneda_invalida"
      | "monto_insuficiente"
      | "revertido"
      | "reembolso_parcial"
      | "error";
    procesadoOk: boolean;
    detalle?: Record<string, unknown> | null;
  },
): Promise<void> {
  try {
    await admin.from("mp_eventos_webhook").insert({
      payment_id: evento.paymentId,
      tipo: evento.tipo,
      referencia: evento.referencia,
      resultado: evento.resultado,
      procesado_ok: evento.procesadoOk,
      detalle: (evento.detalle ?? null) as Json,
    });
  } catch (e) {
    log("warn", "mp.webhook.registro_evento_fallido", {
      error: e instanceof Error ? e.message : String(e),
      resultado: evento.resultado,
    });
  }
}

/**
 * Webhook de Mercado Pago. MP lo llama (server-to-server) cuando cambia un pago.
 * Antes de procesar verificamos la FIRMA de la notificación (HMAC-SHA256 sobre
 * las cabeceras `x-signature` + `x-request-id`) y luego re-verificamos el pago
 * contra la API de MP; si está aprobado marcamos el pedido como pagado mediante
 * `confirmar_pago_externo` (requiere service_role).
 *
 * Respondemos 200 en los caminos de DESCARTE intencional (no es un pago, firma
 * inválida, moneda/monto anómalos): son notificaciones que no debemos procesar
 * y no queremos que MP reintente. En cambio, ante un fallo TRANSITORIO (no se
 * pudo confirmar el pago o excepción inesperada) respondemos 500 para que MP
 * reintente la notificación y el cobro no se pierda. En local (sin URL pública)
 * MP no puede alcanzar esta ruta; en ese caso el pago se valida desde el panel.
 * Requiere `MERCADOPAGO_ACCESS_TOKEN` y `SUPABASE_SERVICE_ROLE_KEY`.
 */

/**
 * Valida la firma del webhook según el esquema oficial de Mercado Pago.
 *
 * `x-signature` viene como `ts=<unix>,v1=<hmac_hex>`. El manifest firmado es
 * `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` y el HMAC se calcula con
 * SHA-256 usando `MERCADOPAGO_WEBHOOK_SECRET`. Comparamos contra `v1` en tiempo
 * constante.
 *
 * Si `MERCADOPAGO_WEBHOOK_SECRET` NO está definido:
 *  - EN PRODUCCIÓN se rechaza (fail-CLOSED): sin secreto no se puede garantizar
 *    que la notificación venga de MP, así que no se procesa ningún pago.
 *  - Fuera de producción se devuelve `true` (el flujo de pagos aún no está en
 *    vivo) tras un `console.warn`, para no estorbar el desarrollo local.
 */
function firmaWebhookValida(req: NextRequest, dataId: string | null): boolean {
  const secreto = process.env.MERCADOPAGO_WEBHOOK_SECRET;
  if (!secreto) {
    if (process.env.NODE_ENV === "production") {
      console.error(
        "[mercadopago/webhook] MERCADOPAGO_WEBHOOK_SECRET no definido EN PRODUCCIÓN: se rechaza la notificación (fail-closed).",
      );
      return false;
    }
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

  // PAY-03 (anti-replay): el `ts` del header debe estar dentro de una ventana
  // de ±5 min respecto al reloj del servidor. Rechaza notificaciones muy viejas
  // (replay de una notificación capturada) o con timestamp futuro. Solo aplica
  // cuando hay secreto configurado (este bloque), nunca en el bypass sin secreto.
  const tsSegundos = Number(ts);
  const ahoraSegundos = Math.floor(Date.now() / 1000);
  if (
    !Number.isFinite(tsSegundos) ||
    Math.abs(ahoraSegundos - tsSegundos) > 300
  ) {
    return false;
  }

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

/**
 * Verificación de la URL del webhook. Al configurar/guardar el webhook, Mercado
 * Pago hace un GET de prueba a esta URL (p. ej. `?topic=payment&id=123456`) y
 * exige una respuesta 2xx para aceptarla. Aquí solo confirmamos disponibilidad
 * (sirve también de health-check); el procesamiento REAL de notificaciones —con
 * verificación de firma— ocurre en `POST`, que es como MP envía los avisos.
 */
export function GET() {
  return new Response("ok", { status: 200 });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const params = req.nextUrl.searchParams;

    const tipo =
      (body as { type?: string }).type ??
      params.get("type") ??
      params.get("topic");
    const paymentId =
      (body as { data?: { id?: string } }).data?.id ??
      params.get("data.id") ??
      params.get("id");

    log("info", "mp.webhook.recibido", { paymentId, tipo });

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
      // C-016: pago APROBADO que no podemos confirmar sin service_role.
      // Fail-CLOSED (500) para que Mercado Pago REINTENTE, en vez de responder
      // 200 y perder un cobro que quedaría sin acreditar.
      if (!admin) {
        capturarError(
          "mp.webhook.sin_service_role",
          "Pago aprobado pero falta SUPABASE_SERVICE_ROLE_KEY",
          { referencia: info.referencia },
        );
        return new Response("error", { status: 500 });
      }
      {
        // Defensa en profundidad antes de confirmar el pago:
        //  1) la moneda reportada por MP debe ser MXN (la tienda solo cobra en
        //     pesos); cualquier otra cosa es anómala y no se procesa.
        //  2) el importe cobrado debe cubrir el monto a pagar del pedido, que se
        //     RELEE del servidor (no se confía en el dato que viaja en el
        //     webhook). Releemos el pago pendiente del pedido por su número.
        if (info.moneda !== "MXN") {
          log("warn", "mp.webhook.moneda_invalida", {
            referencia: info.referencia,
            moneda: info.moneda ?? null,
          });
          await registrarEvento(admin, {
            paymentId: String(paymentId),
            tipo,
            referencia: info.referencia,
            resultado: "moneda_invalida",
            procesadoOk: false,
            detalle: { moneda: info.moneda ?? null },
          });
          return new Response("moneda invalida", { status: 200 });
        }

        const { data: pedido } = await admin
          .from("pedidos")
          .select("id, email, pagos(monto, tipo, estado)")
          .eq("numero", info.referencia)
          .maybeSingle<{
            id: string;
            email: string;
            pagos: { monto: number; tipo: string; estado: string }[] | null;
          }>();

        // Monto esperado = el pago de Mercado Pago de este pedido (lo fijó
        // `crear_pedido`). Si no lo encontramos, no podemos validar el importe.
        const pagoMp = (pedido?.pagos ?? []).find(
          (p) => p.tipo === "mercadopago",
        );
        const montoEsperado = pagoMp?.monto ?? null;
        if (montoEsperado == null) {
          log("warn", "mp.webhook.pedido_sin_monto", {
            referencia: info.referencia,
          });
          return new Response("pedido sin monto", { status: 200 });
        }

        // Tolerancia de 1 centavo por redondeos de MP al cobrar.
        if (info.monto == null || info.monto + 0.01 < montoEsperado) {
          log("warn", "mp.webhook.monto_insuficiente", {
            referencia: info.referencia,
            montoCobrado: info.monto ?? null,
            montoEsperado,
          });
          await registrarEvento(admin, {
            paymentId: String(paymentId),
            tipo,
            referencia: info.referencia,
            resultado: "monto_insuficiente",
            procesadoOk: false,
            detalle: { montoCobrado: info.monto ?? null, montoEsperado },
          });
          return new Response("monto insuficiente", { status: 200 });
        }

        // Confirmamos el pago vía RPC. Si la RPC falla (error de transporte) o
        // devuelve `{ ok: false }` (regla de negocio rechazada), respondemos 500
        // para que Mercado Pago reintente la notificación: nunca damos por bueno
        // un pago que el servidor no pudo confirmar.
        const { data: r, error: rpcError } = await admin.rpc(
          "confirmar_pago_externo",
          {
            p_numero: info.referencia,
            p_referencia: String(paymentId),
          },
        );
        if (rpcError || (r as { ok?: boolean })?.ok === false) {
          // C-004: cobro que no se pudo confirmar → a Sentry, no solo al log.
          // MP reintentará (respondemos 500), pero si el fallo persiste esto es
          // dinero cobrado sin acreditar y debe ALERTAR, no pasar en silencio.
          capturarError("mp.webhook.confirmacion_fallida", rpcError ?? r, {
            referencia: info.referencia,
          });
          await registrarEvento(admin, {
            paymentId: String(paymentId),
            tipo,
            referencia: info.referencia,
            resultado: "error",
            procesadoOk: false,
            detalle: { error: rpcError ?? r },
          });
          return new Response("error", { status: 500 });
        }

        // D11 (3b): la clienta ya había cancelado; el pago quedó como pago tardío y
        // su aviso es compensacion_ofrecida. No es una confirmación.
        const tardio = (r as { tardio?: boolean } | null)?.tardio === true;

        // Pago confirmado correctamente.
        await registrarEvento(admin, {
          paymentId: String(paymentId),
          tipo,
          referencia: info.referencia,
          resultado: "confirmado",
          procesadoOk: true,
          detalle: { monto: info.monto ?? null, montoEsperado, tardio },
        });

        // Correo de "pago confirmado" (best-effort): un pago por Mercado Pago
        // ahora también dispara el recibo, igual que la validación manual. Un
        // fallo de correo NO cambia la respuesta del webhook ni el pago ya hecho.
        if (!tardio && correoActivo() && pedido?.email) {
          try {
            const { asunto, html } = correoPagoConfirmado(info.referencia);
            await enviarCorreo({ para: pedido.email, asunto, html });
          } catch (e) {
            log("warn", "mp.webhook.correo_fallido", {
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }
      }
    } else if (
      info &&
      info.referencia &&
      (info.estado === "refunded" ||
        info.estado === "charged_back" ||
        info.estado === "cancelled")
    ) {
      // C-008: reembolso / contracargo / cancelación de un pago. Sin esto, un
      // pedido reembolsado quedaba 'pagado' con el stock descontado.
      const admin = crearClienteAdmin();
      if (!admin) {
        capturarError(
          "mp.webhook.sin_service_role",
          "Reembolso/contracargo sin SUPABASE_SERVICE_ROLE_KEY",
          { referencia: info.referencia },
        );
        return new Response("error", { status: 500 });
      }

      // Reembolso PARCIAL: no se revierte automáticamente (requiere criterio de
      // negocio sobre qué reponer). Se marca para revisión manual y se acusa
      // recibo (200) para que MP no reintente.
      const esParcial =
        info.estado === "refunded" &&
        info.montoReembolsado != null &&
        info.monto != null &&
        info.montoReembolsado + 0.01 < info.monto;
      if (esParcial) {
        capturarError(
          "mp.webhook.reembolso_parcial",
          "Reembolso parcial: requiere revisión manual",
          {
            referencia: info.referencia,
            montoReembolsado: info.montoReembolsado,
            monto: info.monto,
          },
        );
        await registrarEvento(admin, {
          paymentId: String(paymentId),
          tipo,
          referencia: info.referencia,
          resultado: "reembolso_parcial",
          procesadoOk: false,
          detalle: {
            montoReembolsado: info.montoReembolsado,
            monto: info.monto,
          },
        });
        return new Response("ok", { status: 200 });
      }

      // Reversión TOTAL: repone stock, marca el pago rechazado y el pedido
      // cancelado (idempotente). Si falla, 500 para que MP reintente.
      const { data: r, error: rpcError } = await admin.rpc(
        "revertir_pago_externo",
        { p_numero: info.referencia, p_referencia: String(paymentId) },
      );
      if (rpcError || (r as { ok?: boolean })?.ok === false) {
        capturarError("mp.webhook.reversion_fallida", rpcError ?? r, {
          referencia: info.referencia,
          estado: info.estado,
        });
        await registrarEvento(admin, {
          paymentId: String(paymentId),
          tipo,
          referencia: info.referencia,
          resultado: "error",
          procesadoOk: false,
          detalle: { error: rpcError ?? r, estado: info.estado },
        });
        return new Response("error", { status: 500 });
      }

      log("info", "mp.webhook.revertido", {
        referencia: info.referencia,
        estado: info.estado,
      });
      await registrarEvento(admin, {
        paymentId: String(paymentId),
        tipo,
        referencia: info.referencia,
        resultado: "revertido",
        procesadoOk: true,
        detalle: { estado: info.estado },
      });
    }

    return new Response("ok", { status: 200 });
  } catch (e) {
    capturarError("mp.webhook.excepcion", e);
    return new Response("error", { status: 500 });
  }
}

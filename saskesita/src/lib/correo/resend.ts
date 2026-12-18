/**
 * Envío de correos transaccionales con Resend (API REST).
 * Está "apagado" si no hay `RESEND_API_KEY`: en ese caso `enviarCorreo` no hace
 * nada (no rompe el flujo). Cuando se configura la clave + un remitente de un
 * dominio verificado, los correos se envían de verdad.
 *
 * Variables de entorno:
 *   RESEND_API_KEY   — clave de Resend (re_...).
 *   EMAIL_FROM       — remitente, ej. "Saskesita <hola@saskesita.shop>".
 *                      Sin dominio verificado, Resend solo entrega al correo
 *                      de la cuenta dueña (modo prueba con onboarding@resend.dev).
 */
import { log } from "@/lib/log";

const RESEND_URL = "https://api.resend.com/emails";

/** ¿Está configurado el envío de correos? */
export function correoActivo(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

function remitente(): string {
  return process.env.EMAIL_FROM ?? "Saskesita <onboarding@resend.dev>";
}

interface OpcionesCorreo {
  para: string | string[];
  asunto: string;
  html: string;
  /** Versión de texto plano (los avisos de la bandeja la llevan siempre). */
  texto?: string;
  /** Dirección para responder (el correo de contacto de la tienda). */
  responderA?: string;
  /** `Idempotency-Key` de Resend: el mismo aviso nunca sale dos veces. */
  llaveIdempotencia?: string;
  /**
   * Archivos adjuntos (B4 T5: las fotos del daño de una devolución, D4). Resend
   * acepta hasta 40 MB por correo; 4 fotos de 4 MB son unos 21 MB en base64.
   */
  adjuntos?: { nombre: string; contenidoBase64: string }[];
}

/**
 * Envía un correo. Devuelve `{ ok, status, codigo, id }` (`codigo` = el `name` del error de
 * Resend, p. ej. `concurrent_idempotent_requests`; `id` = el del correo que Resend aceptó,
 * para comprobar después su entrega). Nunca lanza: un fallo de correo no debe tumbar el
 * flujo de negocio (el pedido ya se creó, etc.).
 */
export async function enviarCorreo({
  para,
  asunto,
  html,
  texto,
  responderA,
  llaveIdempotencia,
  adjuntos,
}: OpcionesCorreo): Promise<{ ok: boolean; status?: number; codigo?: string; id?: string }> {
  const clave = process.env.RESEND_API_KEY;
  if (!clave) return { ok: false }; // correo desactivado

  try {
    const res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${clave}`,
        "Content-Type": "application/json",
        ...(llaveIdempotencia ? { "Idempotency-Key": llaveIdempotencia } : {}),
      },
      body: JSON.stringify({
        from: remitente(),
        to: para,
        subject: asunto,
        html,
        ...(texto ? { text: texto } : {}),
        ...(responderA ? { reply_to: responderA } : {}),
        ...(adjuntos?.length
          ? { attachments: adjuntos.map((a) => ({ filename: a.nombre, content: a.contenidoBase64 })) }
          : {}),
      }),
      // Timeout duro: si Resend no responde en 8 s, abortamos en vez de colgar
      // la petición (el correo es best-effort y el flujo no debe esperarlo).
      // Con adjuntos el cuerpo pesa hasta ~21 MB: 30 s (B4 T5).
      signal: AbortSignal.timeout(adjuntos?.length ? 30_000 : 8000),
    });
    let codigo: string | undefined;
    let id: string | undefined;
    if (res.ok) {
      try {
        const leido = (JSON.parse(await res.text()) as { id?: unknown }).id;
        if (typeof leido === "string") id = leido;
      } catch {
        // el cuerpo no era JSON: sin id
      }
    } else {
      // Registramos el fallo para poder diagnosticarlo (p. ej. dominio del
      // remitente sin verificar en Resend). Sigue siendo best-effort: no rompe.
      const detalle = await res.text().catch(() => "");
      log("warn", "correo.envio_fallido", {
        status: res.status,
        asunto,
        detalle: detalle.slice(0, 500),
      });
      try {
        const nombre = (JSON.parse(detalle) as { name?: unknown }).name;
        if (typeof nombre === "string") codigo = nombre;
      } catch {
        // el cuerpo no era JSON: sin código
      }
    }
    return { ok: res.ok, status: res.status, ...(codigo ? { codigo } : {}), ...(id ? { id } : {}) };
  } catch (e) {
    log("warn", "correo.envio_excepcion", {
      asunto,
      error: e instanceof Error ? e.message : String(e),
    });
    return { ok: false };
  }
}

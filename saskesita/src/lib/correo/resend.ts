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
 *   CORREO_PRUEBA_MAILPIT — SOLO pruebas (B4-bis T18): sin RESEND_API_KEY y con la
 *                      dirección LOCAL del Mailpit de la pila (http://127.0.0.1:PUERTO),
 *                      el correo va a su API. Las E2E con la tienda encendida leen ahí
 *                      los avisos. Cualquier otra dirección se ignora.
 */
import { log } from "@/lib/log";

const RESEND_URL = "https://api.resend.com/emails";

/** El Mailpit de la pila local, solo sin Resend y solo en una dirección de esta máquina. */
function mailpitDePrueba(): string | null {
  if (process.env.RESEND_API_KEY) return null;
  const url = process.env.CORREO_PRUEBA_MAILPIT ?? "";
  return /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(url) ? url : null;
}

/** ¿Está configurado el envío de correos? */
export function correoActivo(): boolean {
  return Boolean(process.env.RESEND_API_KEY) || mailpitDePrueba() !== null;
}

function remitente(): string {
  return process.env.EMAIL_FROM ?? "Saskesita <onboarding@resend.dev>";
}

/** «Nombre <correo>» → { Name, Email } (lo que pide la API de Mailpit). */
function remitenteMailpit(): { Email: string; Name?: string } {
  const r = remitente();
  const m = r.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return m ? { Email: m[2], ...(m[1] ? { Name: m[1] } : {}) } : { Email: r.trim() };
}

/** Envío al Mailpit local (pruebas): mismo contrato que Resend, sin adjuntos ni idempotencia real. */
async function enviarAMailpit(
  base: string,
  { para, asunto, html, texto, responderA, llaveIdempotencia }: OpcionesCorreo,
): Promise<{ ok: boolean; status?: number; id?: string }> {
  try {
    const res = await fetch(`${base}/api/v1/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        From: remitenteMailpit(),
        To: (Array.isArray(para) ? para : [para]).map((Email) => ({ Email })),
        ...(responderA ? { ReplyTo: [{ Email: responderA }] } : {}),
        Subject: asunto,
        HTML: html,
        ...(texto ? { Text: texto } : {}),
        ...(llaveIdempotencia ? { Headers: { "X-Aviso-Llave": llaveIdempotencia } } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    });
    let id: string | undefined;
    try {
      const leido = (JSON.parse(await res.text()) as { ID?: unknown }).ID;
      if (typeof leido === "string") id = leido;
    } catch {
      // el cuerpo no era JSON: sin id
    }
    return { ok: res.ok, status: res.status, ...(id ? { id } : {}) };
  } catch (e) {
    log("warn", "correo.mailpit_excepcion", { asunto, error: e instanceof Error ? e.message : String(e) });
    return { ok: false };
  }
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
  if (!clave) {
    const mailpit = mailpitDePrueba();
    // Sin Resend: solo el Mailpit local de las pruebas; si no, correo desactivado.
    return mailpit
      ? enviarAMailpit(mailpit, { para, asunto, html, texto, responderA, llaveIdempotencia })
      : { ok: false };
  }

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

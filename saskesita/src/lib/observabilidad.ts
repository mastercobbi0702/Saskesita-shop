import "server-only";
import { after } from "next/server";
import { log } from "@/lib/log";

/**
 * Captura de errores del camino del dinero (C-005/C-004 de la auditoría).
 *
 * SIEMPRE deja una línea en el logger estructurado (alertable en Vercel por el
 * `evento`) y, si hay `SENTRY_DSN`, ADEMÁS envía a Sentry. El SDK se importa
 * al momento (Sección 6 · E2) y el envío va dentro de `after()`, que corre al
 * terminar la respuesta y mantiene viva la función hasta el `flush`: así no se
 * pierde el primer error tras un arranque en frío aunque el import tarde.
 *
 * Úsalo en los `catch` de las Server Actions de dinero y en el webhook de
 * Mercado Pago, para que un fallo de confirmación no se pierda en silencio.
 */
async function enviarASentry(
  error: Error,
  evento: string,
  contexto: Record<string, unknown>,
): Promise<void> {
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureException(error, { tags: { evento }, extra: contexto });
  await Sentry.flush(2000);
}

export function capturarError(
  evento: string,
  error: unknown,
  contexto: Record<string, unknown> = {},
): void {
  const mensaje = error instanceof Error ? error.message : String(error);

  // Traza local siempre (una línea JSON, filtrable/alertable por `evento`).
  log("error", evento, { ...contexto, error: mensaje });

  if (!process.env.SENTRY_DSN) return;
  const err = error instanceof Error ? error : new Error(mensaje);
  try {
    after(() => enviarASentry(err, evento, contexto).catch(() => {}));
  } catch {
    // Fuera de un request (`after` lanza): se envía sin esperar.
    void enviarASentry(err, evento, contexto).catch(() => {});
  }
}

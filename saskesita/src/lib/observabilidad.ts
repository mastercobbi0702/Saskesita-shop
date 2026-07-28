import "server-only";
import * as Sentry from "@sentry/nextjs";
import { log } from "@/lib/log";

/**
 * Captura de errores del camino del dinero (C-005/C-004 de la auditoría).
 *
 * SIEMPRE deja una línea en el logger estructurado (alertable en Vercel por el
 * `evento`), y ADEMÁS envía a Sentry si hay `SENTRY_DSN` configurado. Sin DSN es
 * un no-op respecto a Sentry: no rompe nada ni exige la cuenta para desplegar,
 * igual que el patrón de Resend (gated por env).
 *
 * Úsalo en los `catch` de las Server Actions de dinero y en el webhook de
 * Mercado Pago, para que un fallo de confirmación no se pierda en silencio.
 */
export function capturarError(
  evento: string,
  error: unknown,
  contexto: Record<string, unknown> = {},
): void {
  const mensaje = error instanceof Error ? error.message : String(error);

  // Traza local siempre (una línea JSON, filtrable/alertable por `evento`).
  log("error", evento, { ...contexto, error: mensaje });

  // Envío a Sentry solo si está configurado (init en instrumentation.ts).
  if (process.env.SENTRY_DSN) {
    Sentry.captureException(error instanceof Error ? error : new Error(mensaje), {
      tags: { evento },
      extra: contexto,
    });
  }
}

/** ¿Está la observabilidad con Sentry activa? (para logs/diagnóstico). */
export function sentryActivo(): boolean {
  return Boolean(process.env.SENTRY_DSN);
}

import type { Instrumentation } from "next";

/**
 * Observabilidad de servidor (C-004 de la auditoría; perezosa desde la
 * Sección 6 · E2).
 *
 * Sentry se carga SOLO en el servidor y SOLO si hay `SENTRY_DSN`, con un
 * `await import()` dentro de `register` (como recomienda la guía de
 * instrumentation de Next). Sin DSN no entra a ningún arranque en frío: antes,
 * el import estático metía ~3 MB en cada función aunque no hubiera DSN.
 * No hay SDK en el navegador (no existe `instrumentation-client.ts`), así que
 * la CSP por nonce no se toca.
 */

/** Opciones de Sentry en un solo lugar (la fase 3 agrega aquí beforeSend). */
function opcionesSentry(dsn: string) {
  return {
    dsn,
    // Muestreo conservador de trazas de rendimiento; los errores van al 100%.
    tracesSampleRate: 0.1,
    environment:
      process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
  };
}

export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init(opcionesSentry(dsn));
}

/**
 * Captura CUALQUIER error de servidor (route handlers, Server Components y
 * Server Actions) que Next intercepte, incluido el webhook de Mercado Pago.
 * Espera el envío: la función de Vercel puede congelarse al responder.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  peticion,
  contexto,
) => {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.captureRequestError(error, peticion, contexto);
  await Sentry.flush(2000);
};

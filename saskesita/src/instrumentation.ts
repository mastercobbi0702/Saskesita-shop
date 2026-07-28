import * as Sentry from "@sentry/nextjs";

/**
 * Observabilidad de servidor (C-004 de la auditoría).
 *
 * Inicializa Sentry SOLO del lado servidor y SOLO si hay `SENTRY_DSN`. No se
 * carga ningún SDK en el navegador (no existe `instrumentation-client.ts`), así
 * que la CSP endurecida por nonce no se toca. Sin DSN, `register` no hace nada
 * y la app funciona igual: los errores siguen quedando en el logger
 * estructurado vía `capturarError`.
 */
export function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;

  Sentry.init({
    dsn,
    // Muestreo conservador de trazas de rendimiento; los errores van al 100%.
    tracesSampleRate: 0.1,
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
  });
}

/**
 * Captura CUALQUIER error de servidor (route handlers, Server Components y
 * Server Actions) que Next intercepte, incluyendo el webhook de Mercado Pago.
 * Es la red que faltaba: un error en la ruta del dinero deja de ser invisible.
 */
export const onRequestError: typeof Sentry.captureRequestError = (
  ...args
) => {
  if (process.env.SENTRY_DSN) Sentry.captureRequestError(...args);
};

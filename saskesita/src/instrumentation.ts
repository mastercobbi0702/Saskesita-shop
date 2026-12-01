import type { Instrumentation } from "next";

/**
 * Observabilidad de servidor (C-004 de la auditoría; perezosa desde la
 * Sección 6 · E2).
 *
 * Sentry se carga SOLO en el servidor y SOLO si hay `SENTRY_DSN`, con un
 * `await import()` (como recomienda la guía de instrumentation de Next). Sin
 * DSN no entra a ningún arranque en frío. Todo lo de Sentry, incluida la
 * limpieza del token `skp_` y las cookies `sk_*` (fase 3, spec §3.8), vive en
 * `@/lib/sentry-servidor` para que este archivo siga pesando casi nada
 * (trinquete `instrumentacionKB`). No hay SDK en el navegador (no existe
 * `instrumentation-client.ts`), así que la CSP por nonce no se toca.
 */
const sentry = () => import("@/lib/sentry-servidor");

export async function register() {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn) return;
  (await sentry()).iniciarSentry(dsn);
}

/**
 * Captura CUALQUIER error de servidor (route handlers, Server Components y
 * Server Actions) que Next intercepte, incluido el webhook de Mercado Pago.
 */
export const onRequestError: Instrumentation.onRequestError = async (
  error,
  peticion,
  contexto,
) => {
  if (!process.env.SENTRY_DSN) return;
  await (await sentry()).capturarErrorDePeticion(error, peticion, contexto);
};

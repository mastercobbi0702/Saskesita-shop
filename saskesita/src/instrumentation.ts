import type { Instrumentation } from "next";

/**
 * Observabilidad de servidor (C-004 de la auditoría; perezosa desde la
 * Sección 6 · E2).
 *
 * Sentry se carga SOLO en el servidor y SOLO si hay `SENTRY_DSN`, con un
 * `await import()` dentro de `register` (como recomienda la guía de
 * instrumentation de Next). Sin DSN no entra a ningún arranque en frío.
 * No hay SDK en el navegador (no existe `instrumentation-client.ts`), así que
 * la CSP por nonce no se toca.
 *
 * Fase 3 (spec §3.8): ningún evento sale con el token del enlace privado
 * (`/p/skp_…`) ni con las cookies `sk_*`.
 */
const RE_ENLACE = /\/p\/skp_[A-Za-z0-9_-]+/g;
const RE_TOKEN = /skp_[A-Za-z0-9_-]{16,}/g;
const RE_COOKIE_SK = /(?:^|;\s*)sk_[^=;]*=[^;]*/g;

function sinCookiesSk(cookie: string): string {
  return cookie.replace(RE_COOKIE_SK, "").replace(/^;\s*/, "");
}

type ConPeticion = {
  request?: { cookies?: unknown; headers?: Record<string, unknown> };
};

/** Copia limpia del evento; null (no se manda) si algo sale mal al limpiarlo. */
function limpiarEvento<T>(evento: T): T | null {
  try {
    const limpio = JSON.parse(
      JSON.stringify(evento)
        .replace(RE_ENLACE, "/p/[token]")
        .replace(RE_TOKEN, "skp_[filtrado]"),
    ) as T & ConPeticion;
    const req = limpio.request;
    if (typeof req?.cookies === "string") {
      req.cookies = sinCookiesSk(req.cookies);
    } else if (req?.cookies && typeof req.cookies === "object") {
      const galletas = req.cookies as Record<string, unknown>;
      for (const k of Object.keys(galletas)) if (k.startsWith("sk_")) delete galletas[k];
    }
    const cabeceras = req?.headers ?? {};
    for (const k of Object.keys(cabeceras)) {
      const v = cabeceras[k];
      if (k.toLowerCase() === "cookie" && typeof v === "string") cabeceras[k] = sinCookiesSk(v);
    }
    return limpio;
  } catch {
    return null;
  }
}

/** Opciones de Sentry en un solo lugar. */
function opcionesSentry(dsn: string) {
  return {
    dsn,
    // Muestreo conservador de trazas de rendimiento; los errores van al 100%.
    tracesSampleRate: 0.1,
    environment:
      process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    beforeSend: <T>(evento: T) => limpiarEvento(evento),
    beforeSendTransaction: <T>(evento: T) => limpiarEvento(evento),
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

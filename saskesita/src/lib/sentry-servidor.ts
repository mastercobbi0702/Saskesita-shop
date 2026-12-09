import * as Sentry from "@sentry/nextjs";
import type { Instrumentation } from "next";

/**
 * Sentry de servidor, cargado SOLO desde `instrumentation.ts` con un
 * `await import()` y solo si hay `SENTRY_DSN`: nada de este módulo pesa en el
 * arranque en frío (trinquete `instrumentacionKB`, Sección 6 · E2).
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

export function iniciarSentry(dsn: string) {
  Sentry.init({
    dsn,
    // Muestreo conservador de trazas de rendimiento; los errores van al 100%.
    tracesSampleRate: 0.1,
    environment:
      process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "development",
    beforeSend: (evento) => limpiarEvento(evento),
    beforeSendTransaction: (evento) => limpiarEvento(evento),
  });
}

/** Captura el error y espera el envío: la función de Vercel puede congelarse al responder. */
export async function capturarErrorDePeticion(
  ...args: Parameters<Instrumentation.onRequestError>
) {
  Sentry.captureRequestError(...args);
  await Sentry.flush(2000);
}

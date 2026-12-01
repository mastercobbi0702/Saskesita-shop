import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sentry perezoso (Sección 6 · E2). `instrumentation.ts` ya no importa Sentry
 * en el nivel superior: sin `SENTRY_DSN` no se carga (ahorra ~3 MB en cada
 * arranque en frío); con DSN se importa dentro de `register`, y
 * `onRequestError` espera el envío (`flush`) antes de que la función se congele.
 */
const sentry = vi.hoisted(() => ({
  cargado: false,
  init: vi.fn(),
  captureRequestError: vi.fn(),
  flush: vi.fn(async () => true),
}));
vi.mock("@sentry/nextjs", () => {
  sentry.cargado = true;
  return {
    init: sentry.init,
    captureRequestError: sentry.captureRequestError,
    flush: sentry.flush,
  };
});

const DSN = "https://clave@o1.ingest.sentry.io/1";
const PETICION = { path: "/", method: "GET", headers: {} };
const CONTEXTO = {
  routerKind: "App Router",
  routePath: "/",
  routeType: "render",
  revalidateReason: undefined,
} as const;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  sentry.cargado = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Unit · instrumentation (Sentry perezoso)", () => {
  it("sin SENTRY_DSN, register no carga Sentry", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const { register } = await import("@/instrumentation");
    await register();
    expect(sentry.cargado).toBe(false);
    expect(sentry.init).not.toHaveBeenCalled();
  });

  it("sin SENTRY_DSN, onRequestError no hace nada", async () => {
    vi.stubEnv("SENTRY_DSN", "");
    const { onRequestError } = await import("@/instrumentation");
    await onRequestError(new Error("x"), PETICION, CONTEXTO);
    expect(sentry.cargado).toBe(false);
    expect(sentry.captureRequestError).not.toHaveBeenCalled();
  });

  it("con SENTRY_DSN, register importa Sentry y lo inicializa", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    const { register } = await import("@/instrumentation");
    await register();
    expect(sentry.cargado).toBe(true);
    expect(sentry.init).toHaveBeenCalledWith(
      expect.objectContaining({ dsn: DSN, tracesSampleRate: 0.1 }),
    );
  });

  it("con SENTRY_DSN, onRequestError captura y espera el envío", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    const { onRequestError } = await import("@/instrumentation");
    const error = new Error("falla en render");
    await onRequestError(error, PETICION, CONTEXTO);
    expect(sentry.captureRequestError).toHaveBeenCalledWith(
      error,
      PETICION,
      CONTEXTO,
    );
    expect(sentry.flush).toHaveBeenCalledWith(2000);
  });

  it("beforeSend quita el token del enlace y las cookies sk_* (3g)", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    const { register } = await import("@/instrumentation");
    await register();
    const opciones = sentry.init.mock.calls[0][0] as {
      beforeSend: (e: unknown) => unknown;
      beforeSendTransaction: (e: unknown) => unknown;
    };
    const token = "skp_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcd";
    const limpio = opciones.beforeSend({
      message: `falló con ${token}`,
      request: {
        url: `https://saskesitashop.com.mx/p/${token}`,
        cookies: { sk_token: token, sk_token_viejo: token, _ga: "1" },
        headers: { cookie: `sk_token=${token}; _ga=1`, "user-agent": "x" },
      },
      tags: { request_path: `/p/${token}` },
    }) as {
      message: string;
      request: { url: string; cookies: unknown; headers: Record<string, string> };
      tags: Record<string, string>;
    };
    expect(JSON.stringify(limpio)).not.toContain(token);
    expect(limpio.request.url).toBe("https://saskesitashop.com.mx/p/[token]");
    expect(limpio.tags.request_path).toBe("/p/[token]");
    expect(limpio.request.cookies).toEqual({ _ga: "1" });
    expect(limpio.request.headers.cookie).toBe("_ga=1");
    expect(limpio.message).toBe("falló con skp_[filtrado]");

    const transaccion = opciones.beforeSendTransaction({
      transaction: `GET /p/${token}`,
      spans: [{ description: `GET /p/${token}` }],
    }) as { transaction: string; spans: { description: string }[] };
    expect(transaccion.transaction).toBe("GET /p/[token]");
    expect(transaccion.spans[0].description).toBe("GET /p/[token]");
  });
});

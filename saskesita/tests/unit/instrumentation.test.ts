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
});

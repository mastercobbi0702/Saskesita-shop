import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `capturarError` (Sección 6 · E2): siempre deja la línea en el log; con DSN,
 * el envío a Sentry ocurre DENTRO de `after()` (no se pierde el primer error
 * tras un arranque en frío aunque el import tarde) y espera `flush(2000)`.
 * Fuera de un request (`after` lanza) se envía sin esperar.
 */
vi.mock("server-only", () => ({}));
const espia = vi.hoisted(() => ({
  after: vi.fn(),
  log: vi.fn(),
  captureException: vi.fn(),
  flush: vi.fn(async () => true),
  cargado: false,
}));
vi.mock("next/server", () => ({ after: espia.after }));
vi.mock("@/lib/log", () => ({ log: espia.log }));
vi.mock("@sentry/nextjs", async () => {
  // Import lento, como en un arranque en frío.
  await new Promise((r) => setTimeout(r, 300));
  espia.cargado = true;
  return { captureException: espia.captureException, flush: espia.flush };
});

import { capturarError } from "@/lib/observabilidad";

const DSN = "https://clave@o1.ingest.sentry.io/1";

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Unit · capturarError (Sentry dentro de after)", () => {
  it("siempre deja una línea en el log estructurado", () => {
    vi.stubEnv("SENTRY_DSN", "");
    capturarError("pago.fallo", new Error("boom"), { pedido: "1001" });
    expect(espia.log).toHaveBeenCalledWith("error", "pago.fallo", {
      pedido: "1001",
      error: "boom",
    });
  });

  it("sin SENTRY_DSN no programa ningún envío", () => {
    vi.stubEnv("SENTRY_DSN", "");
    capturarError("pago.fallo", new Error("boom"));
    expect(espia.after).not.toHaveBeenCalled();
    expect(espia.captureException).not.toHaveBeenCalled();
  });

  it("con SENTRY_DSN el envío ocurre dentro de after y espera flush", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    const error = new Error("boom");
    capturarError("pago.fallo", error, { pedido: "1001" });
    expect(espia.after).toHaveBeenCalledTimes(1);
    expect(espia.captureException).not.toHaveBeenCalled();

    const tarea = espia.after.mock.calls[0][0] as () => Promise<void>;
    await tarea();

    expect(espia.cargado).toBe(true);
    expect(espia.captureException).toHaveBeenCalledWith(error, {
      tags: { evento: "pago.fallo" },
      extra: { pedido: "1001" },
    });
    expect(espia.flush).toHaveBeenCalledWith(2000);
  });

  it("fuera de un request (after lanza) envía sin esperar", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    espia.after.mockImplementationOnce(() => {
      throw new Error("after fuera de un request");
    });
    capturarError("cron.fallo", new Error("boom"));
    await vi.waitFor(
      () => expect(espia.captureException).toHaveBeenCalledTimes(1),
      { timeout: 2000 },
    );
  });

  it("un valor que no es Error se envía envuelto en un Error", async () => {
    vi.stubEnv("SENTRY_DSN", DSN);
    capturarError("pago.fallo", "texto suelto");
    await (espia.after.mock.calls[0][0] as () => Promise<void>)();
    const enviado = espia.captureException.mock.calls[0][0] as Error;
    expect(enviado).toBeInstanceOf(Error);
    expect(enviado.message).toBe("texto suelto");
  });
});

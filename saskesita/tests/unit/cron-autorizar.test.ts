/**
 * `autorizarCron`: 503 sin secreto, 401 si el header no coincide (incluido un
 * secreto de otro largo), null si coincide. La comparación va con
 * `timingSafeEqual` sobre buffers de igual largo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const tse = vi.hoisted(() => ({ spy: vi.fn() }));
vi.mock("node:crypto", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:crypto")>();
  tse.spy.mockImplementation(real.timingSafeEqual);
  return { ...real, default: { ...real, timingSafeEqual: tse.spy }, timingSafeEqual: tse.spy };
});

import { autorizarCron } from "@/lib/seguridad/cron";

const SECRETO = "cron-secreto-de-prueba";
const pedir = (authorization?: string) =>
  new Request("http://localhost/api/cron/x", {
    headers: authorization === undefined ? {} : { authorization },
  });

beforeEach(() => {
  tse.spy.mockClear();
  vi.stubEnv("CRON_SECRET", SECRETO);
});
afterEach(() => vi.unstubAllEnvs());

describe("autorizarCron", () => {
  it("sin CRON_SECRET responde 503 (cerrado)", () => {
    vi.stubEnv("CRON_SECRET", "");
    expect(autorizarCron(pedir(`Bearer ${SECRETO}`))?.status).toBe(503);
  });

  it("el secreto correcto pasa y se compara con timingSafeEqual", () => {
    expect(autorizarCron(pedir(`Bearer ${SECRETO}`))).toBeNull();
    expect(tse.spy).toHaveBeenCalledTimes(1);
  });

  it("sin header, con otro esquema o con un secreto distinto responde 401", () => {
    for (const h of [undefined, "", SECRETO, `Basic ${SECRETO}`, "Bearer otro-secreto-de-prueb"]) {
      expect(autorizarCron(pedir(h))?.status).toBe(401);
    }
  });

  it("un secreto de otro largo se rechaza sin lanzar (timingSafeEqual lanza con largos distintos)", () => {
    expect(() => autorizarCron(pedir(`Bearer ${SECRETO}x`))).not.toThrow();
    expect(autorizarCron(pedir(`Bearer ${SECRETO}x`))?.status).toBe(401);
    expect(autorizarCron(pedir("Bearer "))?.status).toBe(401);
    // Ninguna llamada con largos distintos llega a timingSafeEqual.
    expect(tse.spy).not.toHaveBeenCalled();
  });
});

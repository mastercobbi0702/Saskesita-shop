import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { tokenDeAviso } from "@/lib/avisos/token-aviso";

afterEach(() => vi.unstubAllEnvs());

describe("tokenDeAviso (§3.8)", () => {
  it("es determinista, distinto por aviso y con el formato de los tokens de la BD", () => {
    vi.stubEnv("SK_SECRETO_ENLACES", "secreto-de-prueba");
    const t = tokenDeAviso(41);
    expect(t).toBe(tokenDeAviso(41));
    expect(t).not.toBe(tokenDeAviso(42));
    expect(t).toMatch(/^skp_[A-Za-z0-9_-]{43}$/);
    expect(t).toBe(
      `skp_${createHmac("sha256", "secreto-de-prueba").update("aviso:41").digest("base64url")}`,
    );
  });

  it("sin SK_SECRETO_ENLACES lanza", () => {
    vi.stubEnv("SK_SECRETO_ENLACES", "");
    expect(() => tokenDeAviso(1)).toThrow(/SK_SECRETO_ENLACES/);
  });
});

/**
 * Fase 3g · /api/health agrega `esquema` y `activo` (spec §3.8); `commit`
 * solo sale con Bearer CRON_SECRET. Sin BD: se simulan los clientes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
const lectura = { limit: async () => ({ data: [], error: null }) };
let sinBusqueda = false;
const cliente = {
  from: () => ({ select: () => lectura }),
  rpc: async (fn: string) =>
    fn === "version_esquema"
      ? { data: 36, error: null }
      : fn === "buscar_catalogo" && sinBusqueda
        ? { data: null, error: { code: "PGRST202" } }
        : { data: { pedido_confiable_activo: false }, error: null },
};
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: () => cliente }));
// 7a: `modelo_catalogo` lee como anónimo; sin cliente público daría 503.
vi.mock("@/lib/supabase/publico", () => ({ crearClientePublico: () => cliente }));

import { GET } from "@/app/api/health/route";

beforeEach(() => {
  sinBusqueda = false;
  vi.stubEnv("CRON_SECRET", "secreto-cron");
  vi.stubEnv("VERCEL_GIT_COMMIT_SHA", "abc123");
});
afterEach(() => vi.unstubAllEnvs());

const pedir = (auth?: string) =>
  GET(new Request("http://localhost/api/health", auth ? { headers: { authorization: auth } } : {}));

describe("GET /api/health (3g)", () => {
  it("sin Bearer: esquema y activo, sin commit", async () => {
    const r = await pedir();
    expect(r.status).toBe(200);
    const cuerpo = (await r.json()) as Record<string, unknown>;
    expect(Object.keys(cuerpo).sort()).toEqual(["activo", "checks", "esquema", "status", "ts"]);
    expect(cuerpo.esquema).toBe(36);
    expect(cuerpo.activo).toBe(false);
  });

  it("7b: sin buscar_catalogo como anónimo, 503 con busqueda_catalogo en fail", async () => {
    sinBusqueda = true;
    const r = await pedir();
    expect(r.status).toBe(503);
    const cuerpo = (await r.json()) as { status: string; checks: Record<string, string> };
    expect(cuerpo.status).toBe("degraded");
    expect(cuerpo.checks.busqueda_catalogo).toBe("fail");
    expect(cuerpo.checks.modelo_catalogo).toBe("ok");
  });

  it("con Bearer correcto agrega commit; con uno falso, no", async () => {
    expect(((await (await pedir("Bearer secreto-cron")).json()) as Record<string, unknown>).commit).toBe("abc123");
    expect(await (await pedir("Bearer otro")).json()).not.toHaveProperty("commit");
  });
});

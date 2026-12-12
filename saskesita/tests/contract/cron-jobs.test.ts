/**
 * Pruebas de CONTRATO de los crons de jobs de dinero (C-028): liberar-reservas
 * y vencer-anticipos. Sustituyen el pg_cron que fallaba en silencio por un
 * disparador confiable y OBSERVABLE (alerta a Sentry ante fallo).
 *
 * No tocan la BD: mockean el cliente admin y la observabilidad, e invocan el
 * handler real de cada ruta. Verifican: cierre sin CRON_SECRET (503), Bearer
 * inválido (401), sin service_role (503), éxito (200 + RPC llamada) y que un
 * fallo de la RPC responde 500 y ALERTA (capturarError).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `server-only` (en el guard de cron `autorizarCron`) no resuelve en el entorno
// de test: lo neutralizamos, igual que en rate-limit/webhook.
vi.mock("server-only", () => ({}));

const { crearClienteAdminMock, capturarErrorMock, procesarAvisosMock } = vi.hoisted(() => ({
  crearClienteAdminMock: vi.fn(),
  capturarErrorMock: vi.fn(),
  procesarAvisosMock: vi.fn(async () => ({ enviados: 0, fallidos: 0 })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: crearClienteAdminMock,
}));
vi.mock("@/lib/observabilidad", () => ({ capturarError: capturarErrorMock }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: procesarAvisosMock }));

import { GET as liberarReservas } from "@/app/api/cron/liberar-reservas/route";
import { GET as vencerAnticipos } from "@/app/api/cron/vencer-anticipos/route";

const SECRETO = "cron-secreto-de-prueba";

function pedir(ruta: string, authorization?: string): Request {
  const headers: Record<string, string> = {};
  if (authorization !== undefined) headers.authorization = authorization;
  return new Request(`http://localhost${ruta}`, { headers });
}

function fakeAdmin(rpc: { data: unknown; error: unknown }) {
  return { rpc: vi.fn().mockResolvedValue(rpc) };
}

beforeEach(() => {
  crearClienteAdminMock.mockReset();
  capturarErrorMock.mockReset();
  vi.stubEnv("CRON_SECRET", SECRETO);
});
afterEach(() => vi.unstubAllEnvs());

// Cada job comparte contrato: lo probamos con una tabla.
const JOBS = [
  {
    nombre: "liberar-reservas",
    handler: liberarReservas,
    ruta: "/api/cron/liberar-reservas",
    rpc: "liberar_reservas_vencidas",
    evento: "cron.liberar_reservas.fallo",
  },
  {
    nombre: "vencer-anticipos",
    handler: vencerAnticipos,
    ruta: "/api/cron/vencer-anticipos",
    rpc: "vencer_anticipos_preventa",
    evento: "cron.vencer_anticipos.fallo",
  },
];

for (const job of JOBS) {
  describe(`cron ${job.nombre} · contrato`, () => {
    it("sin CRON_SECRET queda cerrado (503)", async () => {
      vi.stubEnv("CRON_SECRET", "");
      const res = await job.handler(pedir(job.ruta, `Bearer ${SECRETO}`));
      expect(res.status).toBe(503);
    });

    it("Bearer inválido → 401", async () => {
      const res = await job.handler(pedir(job.ruta, "Bearer otro"));
      expect(res.status).toBe(401);
    });

    it("sin service_role → 503", async () => {
      crearClienteAdminMock.mockReturnValue(null);
      const res = await job.handler(pedir(job.ruta, `Bearer ${SECRETO}`));
      expect(res.status).toBe(503);
    });

    it("éxito: 200 y llama la RPC del job", async () => {
      const admin = fakeAdmin({ data: { ok: true }, error: null });
      crearClienteAdminMock.mockReturnValue(admin);
      const res = await job.handler(pedir(job.ruta, `Bearer ${SECRETO}`));
      expect(res.status).toBe(200);
      expect(admin.rpc).toHaveBeenCalledWith(job.rpc);
    });

    it("fallo de la RPC → 500 y ALERTA (no falla en silencio)", async () => {
      const admin = fakeAdmin({ data: null, error: { message: "boom" } });
      crearClienteAdminMock.mockReturnValue(admin);
      const res = await job.handler(pedir(job.ruta, `Bearer ${SECRETO}`));
      expect(res.status).toBe(500);
      expect(capturarErrorMock).toHaveBeenCalledWith(
        job.evento,
        expect.anything(),
      );
    });
  });
}

describe("cron liberar-reservas · pasos de la fase 3f", () => {
  it("además programa recordatorios y procesa la bandeja (huérfanos apagados)", async () => {
    const admin = fakeAdmin({ data: 3, error: null });
    crearClienteAdminMock.mockReturnValue(admin);
    procesarAvisosMock.mockClear();
    const res = await liberarReservas(pedir("/api/cron/liberar-reservas", `Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith("programar_recordatorios");
    expect(admin.rpc).not.toHaveBeenCalledWith("subidas_huerfanas", expect.anything());
    expect(procesarAvisosMock).toHaveBeenCalledWith({ limite: 20 });
    expect(await res.json()).toMatchObject({ ok: true, avisos: { enviados: 0, fallidos: 0 }, huerfanos: null });
  });

  it("si programar_recordatorios falla, alerta pero no tumba la corrida", async () => {
    const admin = {
      rpc: vi.fn(async (fn: string) =>
        fn === "programar_recordatorios" ? { data: null, error: { message: "boom" } } : { data: 1, error: null },
      ),
    };
    crearClienteAdminMock.mockReturnValue(admin);
    const res = await liberarReservas(pedir("/api/cron/liberar-reservas", `Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.programar_recordatorios.fallo", expect.anything());
  });
});

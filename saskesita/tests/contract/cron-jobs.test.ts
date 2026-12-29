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

// P5·T6 (diseño 12, paso 2; contrato 5.11 y D26): el cron diario borra del depósito `mensajes` las fotos sin
// fila que le da fotos_mensajes_por_borrar(1000), en tandas de 100 y ANTES de liberar_reservas_vencidas.
// Atrapa sus propios errores: un fallo avisa a Sentry y no tumba lo demás. No depende de LIMPIEZA_HUERFANOS.
describe("cron liberar-reservas · las fotos del chat (0053, P5·T6)", () => {
  type Respuesta = { data: unknown; error: unknown };
  const CONV = "00000000-0000-4000-8000-0000000000c1";
  const rutas = (n: number) => Array.from({ length: n }, (_, i) => `${CONV}/${String(i).padStart(4, "0")}.jpg`);
  const correr = () => liberarReservas(pedir("/api/cron/liberar-reservas", `Bearer ${SECRETO}`));

  /** El cliente admin: `rpc` por función y el `remove` del depósito. */
  function adminConFotos(o: {
    fotos?: () => Promise<Respuesta>;
    liberar?: Respuesta;
    remove?: (rutas: string[]) => Promise<Respuesta>;
  }) {
    // Con el tipo explícito: `tsc` revisa también tests/ y `mock.calls` queda como [string[]].
    const remove = vi.fn<(rutas: string[]) => Promise<Respuesta>>(
      o.remove ?? (async (r) => ({ data: r.map((name) => ({ name })), error: null })),
    );
    const from = vi.fn(() => ({ remove }));
    const rpc = vi.fn(async (fn: string): Promise<Respuesta> => {
      if (fn === "fotos_mensajes_por_borrar") {
        return o.fotos ? o.fotos() : { data: { rutas: [], alerta: null }, error: null };
      }
      if (fn === "liberar_reservas_vencidas") return o.liberar ?? { data: 0, error: null };
      return { data: null, error: null };
    });
    crearClienteAdminMock.mockReturnValue({ rpc, storage: { from } });
    return { rpc, from, remove };
  }

  beforeEach(() => {
    procesarAvisosMock.mockClear();
    vi.stubEnv("LIMPIEZA_HUERFANOS", "");
  });

  it("llama a fotos_mensajes_por_borrar con p_tope 1000 antes de liberar_reservas_vencidas, aunque LIMPIEZA_HUERFANOS esté apagada", async () => {
    const { rpc, remove } = adminConFotos({});
    const res = await correr();
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("fotos_mensajes_por_borrar", { p_tope: 1000 });
    const orden = rpc.mock.calls.map((c) => c[0]);
    expect(orden.indexOf("fotos_mensajes_por_borrar")).toBeGreaterThanOrEqual(0);
    expect(orden.indexOf("fotos_mensajes_por_borrar")).toBeLessThan(orden.indexOf("liberar_reservas_vencidas"));
    expect(remove).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ ok: true, huerfanos: null, fotos_mensajes: 0 });
  });

  it("con 250 rutas hace 3 llamadas a remove del depósito mensajes (100, 100 y 50)", async () => {
    const todas = rutas(250);
    const { from, remove } = adminConFotos({
      fotos: async () => ({ data: { rutas: todas, alerta: null }, error: null }),
    });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(from.mock.calls).toEqual([["mensajes"], ["mensajes"], ["mensajes"]]);
    expect(remove.mock.calls.map(([r]) => r)).toEqual([todas.slice(0, 100), todas.slice(100, 200), todas.slice(200)]);
    expect(capturarErrorMock).not.toHaveBeenCalled();
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: 250 });
  });

  it("con la alerta del tope no borra nada y la manda a Sentry", async () => {
    const alerta = "Hay 1001 fotos de mensajes sin fila en mensajes/ (tope 1000): revísalas antes de borrar.";
    const { remove } = adminConFotos({ fotos: async () => ({ data: { rutas: [], alerta }, error: null }) });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(remove).not.toHaveBeenCalled();
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.alerta", new Error(alerta));
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: 0 });
  });

  it("si la RPC responde con error, avisa y no tumba lo demás", async () => {
    const { rpc, remove } = adminConFotos({ fotos: async () => ({ data: null, error: { message: "boom" } }) });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.fallo", { message: "boom" });
    expect(remove).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("liberar_reservas_vencidas");
    expect(rpc).toHaveBeenCalledWith("programar_recordatorios");
    expect(procesarAvisosMock).toHaveBeenCalledWith({ limite: 20 });
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: null });
  });

  it("si la RPC lanza, avisa y no tumba lo demás", async () => {
    const red = new Error("fetch failed");
    const { rpc } = adminConFotos({ fotos: () => Promise.reject(red) });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.fallo", red);
    expect(rpc).toHaveBeenCalledWith("liberar_reservas_vencidas");
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: null });
  });

  it("si una tanda falla, avisa y no manda las que siguen: lo que queda se borra mañana", async () => {
    const todas = rutas(250);
    let vuelta = 0;
    const { remove } = adminConFotos({
      fotos: async () => ({ data: { rutas: todas, alerta: null }, error: null }),
      remove: async () => (++vuelta === 2 ? { data: null, error: { message: "storage caído" } } : { data: [], error: null }),
    });
    const res = await correr();
    expect(res.status).toBe(200);
    expect(remove).toHaveBeenCalledTimes(2);
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.fotos_mensajes.borrado_fallo", { message: "storage caído" });
    expect(await res.json()).toMatchObject({ ok: true, fotos_mensajes: null });
  });

  it("si liberar_reservas_vencidas falla, la ruta responde 500 pero el borrado ya corrió", async () => {
    const { remove } = adminConFotos({
      fotos: async () => ({ data: { rutas: rutas(3), alerta: null }, error: null }),
      liberar: { data: null, error: { message: "boom" } },
    });
    const res = await correr();
    expect(res.status).toBe(500);
    expect(remove).toHaveBeenCalledWith(rutas(3));
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.liberar_reservas.fallo", { message: "boom" });
    expect(capturarErrorMock).not.toHaveBeenCalledWith("cron.fotos_mensajes.fallo", expect.anything());
  });
});

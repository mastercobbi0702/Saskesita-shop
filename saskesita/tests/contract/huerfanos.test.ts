/**
 * Contrato de la limpieza de subidas huérfanas en /api/cron/liberar-reservas
 * (§5): apagada sin LIMPIEZA_HUERFANOS=on; encendida borra solo lo que
 * devuelve subidas_huerfanas; con la alerta del tope no borra nada.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { crearClienteAdminMock, capturarErrorMock } = vi.hoisted(() => ({
  crearClienteAdminMock: vi.fn(),
  capturarErrorMock: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: crearClienteAdminMock }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: capturarErrorMock }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn(async () => ({ enviados: 0, fallidos: 0 })) }));

import { GET } from "@/app/api/cron/liberar-reservas/route";

function admin(huerfanos: { rutas: string[]; alerta: string | null }) {
  const remove = vi.fn(async () => ({ data: [], error: null }));
  return {
    remove,
    rpc: vi.fn(async (fn: string) =>
      fn === "subidas_huerfanas" ? { data: huerfanos, error: null } : { data: 0, error: null },
    ),
    storage: { from: vi.fn(() => ({ remove })) },
  };
}
const pedir = () =>
  new Request("http://localhost/api/cron/liberar-reservas", { headers: { authorization: "Bearer s" } });

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", "s");
  crearClienteAdminMock.mockReset();
  capturarErrorMock.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("huérfanos · contrato", () => {
  it("apagada por omisión: ni consulta ni borra", async () => {
    const a = admin({ rutas: ["pedidos/x/y/z.png"], alerta: null });
    crearClienteAdminMock.mockReturnValue(a);
    const res = await GET(pedir());
    expect((await res.json()).huerfanos).toBeNull();
    expect(a.rpc).not.toHaveBeenCalledWith("subidas_huerfanas", expect.anything());
    expect(a.remove).not.toHaveBeenCalled();
  });

  it("encendida: borra exactamente las rutas devueltas, en el bucket comprobantes", async () => {
    vi.stubEnv("LIMPIEZA_HUERFANOS", "on");
    const a = admin({ rutas: ["pedidos/a/b/c.png", "pedidos/a/b/d.pdf"], alerta: null });
    crearClienteAdminMock.mockReturnValue(a);
    const res = await GET(pedir());
    expect(a.rpc).toHaveBeenCalledWith("subidas_huerfanas", { p_dias: 7, p_tope: 20 });
    expect(a.storage.from).toHaveBeenCalledWith("comprobantes");
    expect(a.remove).toHaveBeenCalledWith(["pedidos/a/b/c.png", "pedidos/a/b/d.pdf"]);
    expect((await res.json()).huerfanos).toBe(2);
  });

  it("con la alerta del tope no borra nada y alerta", async () => {
    vi.stubEnv("LIMPIEZA_HUERFANOS", "on");
    const a = admin({ rutas: [], alerta: "más de 20 huérfanos" });
    crearClienteAdminMock.mockReturnValue(a);
    await GET(pedir());
    expect(a.remove).not.toHaveBeenCalled();
    expect(capturarErrorMock).toHaveBeenCalledWith("cron.huerfanos.alerta", expect.anything());
  });
});

/**
 * 3h · Enmienda al contrato de 3g: `ConfigCheckout.preventaNoLiquidada`.
 *
 * La casilla de la pena, la Política y la Ayuda eligen su variante según la
 * regla vigente (A.3: «con su variante según preventa_no_liquidada»), que
 * `obtener_config_publica()` (3a) ya expone. Solo se aceptan los dos valores
 * del CHECK; cualquier otra cosa cae al valor por omisión, `saldo_a_favor`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/supabase/publico", () => ({
  crearClientePublico: () => ({ rpc: rpcMock }),
}));

import { obtenerConfigCheckout } from "@/lib/datos/config-publica";

beforeEach(() => rpcMock.mockReset());

describe("3h · ConfigCheckout.preventaNoLiquidada", () => {
  it("lee 'retener' cuando la regla vigente es retener", async () => {
    rpcMock.mockResolvedValue({ data: { preventa_no_liquidada: "retener" }, error: null });
    expect((await obtenerConfigCheckout()).preventaNoLiquidada).toBe("retener");
  });

  it("lee 'saldo_a_favor' tal cual", async () => {
    rpcMock.mockResolvedValue({ data: { preventa_no_liquidada: "saldo_a_favor" }, error: null });
    expect((await obtenerConfigCheckout()).preventaNoLiquidada).toBe("saldo_a_favor");
  });

  it("sin la clave o con un valor desconocido, usa 'saldo_a_favor'", async () => {
    rpcMock.mockResolvedValue({ data: {}, error: null });
    expect((await obtenerConfigCheckout()).preventaNoLiquidada).toBe("saldo_a_favor");
    rpcMock.mockResolvedValue({ data: { preventa_no_liquidada: "otra" }, error: null });
    expect((await obtenerConfigCheckout()).preventaNoLiquidada).toBe("saldo_a_favor");
  });

  it("tope de la pena y legado: los de la config si vienen; si no, los de 3a", async () => {
    rpcMock.mockResolvedValue({
      data: { pena_preventa_tope: "anticipo_minimo", preventa_no_liquidada_legado: "retener" },
      error: null,
    });
    const c = await obtenerConfigCheckout();
    expect([c.penaTope, c.legado]).toEqual(["anticipo_minimo", "retener"]);
    rpcMock.mockResolvedValue({ data: {}, error: null });
    const d = await obtenerConfigCheckout();
    expect([d.penaTope, d.legado]).toEqual(["todo_lo_adelantado", "saldo_a_favor"]);
  });
});

/**
 * B4 T1 · Contrato de `ajustarInventarioAction` (0048 §2, D14): la pantalla
 * de inventario es de la administradora y el almacén; los códigos de la RPC
 * llegan con su mensaje (no el genérico «No se pudo ajustar el inventario.»)
 * y la caché de la tienda se invalida con `updateTag` (R10) solo si guardó.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import { ajustarInventarioAction } from "@/lib/datos/acciones-admin";
import { mensajeDeError } from "@/lib/errores/codigos";
import { clienteFalso } from "../helpers/panel-falso";

const VARIANTE = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("ajustarInventarioAction (B4 T1)", () => {
  it("guarda con la nota y devuelve el stock nuevo; invalida la caché con updateTag", async () => {
    const sb = clienteFalso({
      ajustar_inventario: {
        data: { ok: true, stock_actual: 5, stock_reservado: 0, movimiento_id: "m1" },
        error: null,
      },
    });
    m.createClient.mockResolvedValue(sb);

    const r = await ajustarInventarioAction(VARIANTE, 3, "reabasto", "Llegó caja");

    expect(r).toEqual({ ok: true, stock: 5 });
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora", "almacen"] });
    expect(sb.rpc).toHaveBeenCalledWith("ajustar_inventario", {
      p_variante_id: VARIANTE,
      p_delta: 3,
      p_motivo: "reabasto",
      p_nota: "Llegó caja",
    });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it.each(["STOCK_APARTADO", "STOCK_INSUFICIENTE", "DELTA_INVALIDO", "MOTIVO_INVALIDO"])(
    "traduce %s a su mensaje y no invalida la caché",
    async (codigo) => {
      m.createClient.mockResolvedValue(
        clienteFalso({ ajustar_inventario: { data: null, error: { message: codigo } } }),
      );

      const r = await ajustarInventarioAction(VARIANTE, -10, "merma");

      expect(r).toEqual({ ok: false, codigo, error: mensajeDeError(codigo) });
      expect(r.ok === false && r.error).not.toBe("No se pudo ajustar el inventario.");
      expect(m.updateTag).not.toHaveBeenCalled();
    },
  );

  it("la auxiliar (u otra sesión sin el rol) recibe ROL_INSUFICIENTE y no llega a la RPC", async () => {
    const sb = clienteFalso({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);

    const r = await ajustarInventarioAction(VARIANTE, 1, "ajuste");

    expect(r).toEqual({ ok: false, codigo: "ROL_INSUFICIENTE", error: mensajeDeError("ROL_INSUFICIENTE") });
    expect(sb.rpc).not.toHaveBeenCalledWith("ajustar_inventario", expect.anything());
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

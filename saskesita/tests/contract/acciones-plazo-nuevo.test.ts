/**
 * B5 T8 (B/PV-06; T&C 6.9, viñeta «No aplicamos esta pena…»): contrato de «Dar plazo nuevo y
 * avisarle» (darPlazoNuevoPreventaAction). Qué RPC llama y con qué argumentos, qué rechaza sin
 * llegar a la BD, cuándo manda los avisos del pedido y cuándo revalida el catálogo. Sin BD.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  updateTag: vi.fn(),
  after: vi.fn(),
  procesarAvisos: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: m.procesarAvisos }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
vi.mock("@/lib/datos/productos-admin", () => ({ contarPreventasAbiertas: vi.fn() }));

import { darPlazoNuevoPreventaAction } from "@/lib/datos/acciones-preventa";
import { mensajeDeError } from "@/lib/errores/codigos";
import { clienteFalso } from "../helpers/panel-falso";

const PEDIDO = "66666666-6666-4666-8666-666666666666";
const NOTA = "El sitio no le dejó subir su comprobante el 3 de enero";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("darPlazoNuevoPreventaAction", () => {
  it("una nota de menos de 5 letras, de más de 500 o una causa fuera de la lista: MOTIVO_INVALIDO sin llamar la RPC", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const invalido = { ok: false, codigo: "MOTIVO_INVALIDO", error: mensajeDeError("MOTIVO_INVALIDO") };
    expect(await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "falla_nuestra", nota: "  abc  " })).toEqual(
      invalido,
    );
    expect(
      await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "fuerza_mayor", nota: "x".repeat(501) }),
    ).toEqual(invalido);
    expect(
      await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "otra" as "falla_nuestra", nota: NOTA }),
    ).toEqual(invalido);
    // Cuenta letras como char_length de la BD, no unidades de JS: tres emojis son 3, no 6.
    expect(await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "falla_nuestra", nota: "😀😀😀" })).toEqual(
      invalido,
    );
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("con datos válidos llama la RPC con la nota recortada y, con ok, manda los avisos del pedido", async () => {
    const sb = clienteFalso({
      dar_plazo_nuevo_preventa: {
        data: { ok: true, resultado: "plazo_nuevo", vence_en: "2027-01-10T05:59:59Z", revertida: false },
        error: null,
      },
    });
    m.createClient.mockResolvedValue(sb);
    const r = await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "fuerza_mayor", nota: `  ${NOTA}  ` });
    expect(r).toMatchObject({ ok: true, datos: { resultado: "plazo_nuevo", revertida: false } });
    expect(sb.rpc).toHaveBeenCalledWith("dar_plazo_nuevo_preventa", {
      p_pedido_id: PEDIDO,
      p_causa: "fuerza_mayor",
      p_nota: NOTA,
    });
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(m.after).toHaveBeenCalledTimes(1);
    await (m.after.mock.calls[0][0] as () => Promise<void>)();
    expect(m.procesarAvisos).toHaveBeenCalledWith({ pedidoId: PEDIDO });
    // Sin reversa no cambió el inventario: no hay nada que revalidar.
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("el tope de 500 también cuenta letras como la BD: 300 emojis (600 unidades de JS) sí llegan a la RPC", async () => {
    const sb = clienteFalso({ dar_plazo_nuevo_preventa: { data: { ok: true, resultado: "sin_cambio" }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const nota = "😀".repeat(300);
    expect(await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "falla_nuestra", nota })).toMatchObject({
      ok: true,
    });
    expect(sb.rpc).toHaveBeenCalledWith("dar_plazo_nuevo_preventa", {
      p_pedido_id: PEDIDO,
      p_causa: "falla_nuestra",
      p_nota: nota,
    });
  });

  it("si revirtió la pena (la pieza se apartó otra vez) revalida el catálogo", async () => {
    const sb = clienteFalso({
      dar_plazo_nuevo_preventa: {
        data: { ok: true, resultado: "plazo_nuevo", vence_en: "2027-01-10T05:59:59Z", revertida: true },
        error: null,
      },
    });
    m.createClient.mockResolvedValue(sb);
    await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "falla_nuestra", nota: NOTA });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("un error de la BD llega con su texto y no manda avisos", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ dar_plazo_nuevo_preventa: { data: null, error: { message: "SIN_PENA" } } }),
    );
    expect(await darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "falla_nuestra", nota: NOTA })).toEqual({
      ok: false,
      codigo: "SIN_PENA",
      error: "A este pedido no se le aplicó la pena: no hay nada que revertir.",
    });
    expect(m.after).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("exige el mismo origen: con un origen ajeno lanza ORIGEN_INVALIDO y no llama la RPC", async () => {
    m.exigirMismoOrigen.mockRejectedValueOnce(new Error("ORIGEN_INVALIDO"));
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await expect(
      darPlazoNuevoPreventaAction({ pedidoId: PEDIDO, causa: "falla_nuestra", nota: NOTA }),
    ).rejects.toThrow("ORIGEN_INVALIDO");
    expect(sb.rpc).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });
});

/**
 * 3i · Contrato de las acciones de «Esperando pago» que no son de revisión:
 * reenviar el enlace, «Ya le avisé» y la contra entrega. Ninguna manda correo
 * directo: las RPC encolan el aviso y `after()` dispara la bandeja.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  revalidateTag: vi.fn(),
  after: vi.fn(),
  enviarCorreo: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ revalidateTag: m.revalidateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
// El correo "activo" con un pedido legible haría que cualquier envío directo se notara en `enviarCorreo`.
vi.mock("@/lib/correo/resend", () => ({ correoActivo: () => true, enviarCorreo: m.enviarCorreo }));

import {
  ajustarInventarioAction,
  entregarContraEntregaAction,
  registrarPagoEfectivoAction,
} from "@/lib/datos/acciones-admin";
import { reenviarEnlaceAction } from "@/lib/datos/acciones-enlaces-panel";
import { iniciarPlazoLiquidacionAction } from "@/lib/datos/acciones-preventa";
import { clienteFalso } from "../helpers/panel-falso";

const PAGO = "11111111-1111-4111-8111-111111111111";
const PEDIDO = "22222222-2222-4222-8222-222222222222";
const PEDIDO_LEGIBLE = { numero: "SK-1", email: "clienta@ejemplo.test", pedido_items: [] };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("reenviarEnlaceAction", () => {
  it("reenvía con o sin revocar y deja el correo para después", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await reenviarEnlaceAction(PEDIDO, true);
    expect(r.ok).toBe(true);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("reenviar_enlace_pedido", { p_pedido_id: PEDIDO, p_revocar: true });
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.enviarCorreo).not.toHaveBeenCalled();
  });
});

describe("iniciarPlazoLiquidacionAction («Ya le avisé»)", () => {
  it("arranca el plazo del saldo", async () => {
    const sb = clienteFalso({}, { pedidos: PEDIDO_LEGIBLE });
    m.createClient.mockResolvedValue(sb);
    await iniciarPlazoLiquidacionAction(PAGO, PEDIDO);
    expect(sb.rpc).toHaveBeenCalledWith("iniciar_plazo_liquidacion", { p_pago_id: PAGO });
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.enviarCorreo).not.toHaveBeenCalled();
  });

  it("un error vuelve con su código", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ iniciar_plazo_liquidacion: { data: null, error: { message: "ROL_INSUFICIENTE" } } }),
    );
    expect(await iniciarPlazoLiquidacionAction(PAGO, PEDIDO)).toMatchObject({
      ok: false,
      codigo: "ROL_INSUFICIENTE",
    });
    expect(m.after).not.toHaveBeenCalled();
  });
});

describe("contra entrega", () => {
  it("«Pagado» llama registrar_pago_contra_entrega", async () => {
    const sb = clienteFalso({}, { pedidos: PEDIDO_LEGIBLE });
    m.createClient.mockResolvedValue(sb);
    await registrarPagoEfectivoAction(PEDIDO);
    expect(sb.rpc).toHaveBeenCalledWith("registrar_pago_contra_entrega", { p_pedido_id: PEDIDO });
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.enviarCorreo).not.toHaveBeenCalled();
  });

  it("«Entregado y pagado» llama entregar_contra_entrega", async () => {
    const sb = clienteFalso({}, { pedidos: PEDIDO_LEGIBLE });
    m.createClient.mockResolvedValue(sb);
    await entregarContraEntregaAction(PEDIDO);
    expect(sb.rpc).toHaveBeenCalledWith("entregar_contra_entrega", { p_pedido_id: PEDIDO });
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.enviarCorreo).not.toHaveBeenCalled();
  });

  it("sin disponible para el tardío vuelve SIN_STOCK_TARDIO", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ entregar_contra_entrega: { data: null, error: { message: "SIN_STOCK_TARDIO" } } }),
    );
    expect(await entregarContraEntregaAction(PEDIDO)).toMatchObject({ ok: false, codigo: "SIN_STOCK_TARDIO" });
  });
});

describe("ajustarInventarioAction (3k · origen)", () => {
  it("exige el mismo origen antes de tocar el inventario", async () => {
    const sb = clienteFalso({ ajustar_inventario: { data: { stock_actual: 7 }, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await ajustarInventarioAction("33333333-3333-4333-8333-333333333333", 2, "reabasto");
    expect(r).toEqual({ ok: true, stock: 7 });
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
  });

  it("con un origen ajeno lanza ORIGEN_INVALIDO y no llama a la RPC", async () => {
    m.exigirMismoOrigen.mockRejectedValueOnce(new Error("ORIGEN_INVALIDO"));
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await expect(ajustarInventarioAction("33333333-3333-4333-8333-333333333333", 2)).rejects.toThrow(
      "ORIGEN_INVALIDO",
    );
    expect(sb.rpc).not.toHaveBeenCalled();
  });
});

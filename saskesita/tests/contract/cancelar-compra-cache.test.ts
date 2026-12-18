/**
 * B2 T13 (CAT-10/2, F12/5) · `cancelarCompraAction` devuelve piezas al
 * inventario: si la cancelación sale bien, invalida `productos` con `updateTag`
 * (la ficha y el catálogo vuelven a ofrecerlas al momento). Si la BD la
 * rechaza, no toca la caché. Sin BD.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  updateTag: vi.fn(),
  after: vi.fn(),
  rpc: vi.fn(),
  limitePorIp: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  capturarError: vi.fn(),
}));

vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/seguridad/rate-limit", () => ({ limitePorIp: m.limitePorIp }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: async () => null }));
vi.mock("@/lib/acceso/cookie", () => ({
  fijarCookieAcceso: vi.fn(),
  leerTokenPedido: async () => "skp_abc",
  leerTokenViejo: vi.fn(),
  olvidarCookie: vi.fn(),
  olvidarTokenViejo: vi.fn(),
}));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/correo/resend", () => ({ enviarCorreo: vi.fn() }));

import { cancelarCompraAction, solicitarDevolucionAction } from "@/lib/datos/acciones-mi-pedido";
import { mensajeDeError } from "@/lib/errores/codigos";

beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  m.limitePorIp.mockResolvedValue(true);
});

describe("B2 T13 · cancelarCompraAction y la caché del catálogo", () => {
  it("cancelada: invalida productos con updateTag, una vez", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, total: true }, error: null });
    expect(await cancelarCompraAction("SK-01023", "123456", null)).toEqual({ ok: true, total: true });
    expect(m.rpc).toHaveBeenCalledWith("cancelar_por_clienta", {
      p_numero: "SK-01023",
      p_token: "skp_abc",
      p_auth_uid: null,
      p_codigo: "123456",
      p_item_ids: null,
    });
    expect(m.updateTag).toHaveBeenCalledTimes(1);
    expect(m.updateTag).toHaveBeenCalledWith("productos");
  });

  it("la BD la rechaza (código vencido o pedido ya cancelado): no toca la caché", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "CODIGO_INVALIDO" } });
    expect(await cancelarCompraAction("SK-01023", "000000", null)).toEqual({
      ok: false,
      error: mensajeDeError("CODIGO_INVALIDO"),
    });
    m.rpc.mockResolvedValue({ data: { ok: false, error: "PEDIDO_CANCELADO" }, error: null });
    expect(await cancelarCompraAction("SK-01023", "123456", null)).toEqual({
      ok: false,
      error: mensajeDeError("PEDIDO_CANCELADO"),
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("sin intentos disponibles: ni la RPC ni la caché", async () => {
    m.limitePorIp.mockResolvedValue(false);
    expect(await cancelarCompraAction("SK-01023", "123456", null)).toEqual({
      ok: false,
      error: mensajeDeError("DEMASIADOS_INTENTOS"),
    });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

// B4 T10 (C/H8): «Quiero devolverlas» de un mixto atrasado manda las piezas de existencia que trae
// `devolver_existencia.item_ids`; «Quiero devolverlo» sigue mandando null (todo el pedido).
describe("B4 T10 · solicitarDevolucionAction con las piezas elegidas", () => {
  it("con itemIds los manda; sin ellos, null", async () => {
    m.rpc.mockResolvedValue({ data: { ok: true, enviar_antes_de: "2026-12-30T05:59:59Z" }, error: null });
    expect(await solicitarDevolucionAction("SK-01023", "123456", ["r-existencia"])).toEqual({
      ok: true,
      enviarAntesDe: "2026-12-30T05:59:59Z",
    });
    expect(m.rpc).toHaveBeenLastCalledWith("solicitar_devolucion", {
      p_numero: "SK-01023",
      p_token: "skp_abc",
      p_auth_uid: null,
      p_codigo: "123456",
      p_item_ids: ["r-existencia"],
    });
    await solicitarDevolucionAction("SK-01023", "123456");
    expect(m.rpc).toHaveBeenLastCalledWith("solicitar_devolucion", expect.objectContaining({ p_item_ids: null }));
    await solicitarDevolucionAction("SK-01023", "123456", []);
    expect(m.rpc).toHaveBeenLastCalledWith("solicitar_devolucion", expect.objectContaining({ p_item_ids: null }));
  });
});

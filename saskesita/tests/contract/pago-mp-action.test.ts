/**
 * 3h · Contrato de `iniciarPagoMercadoPagoAction(numero)` (spec §3.8; mapa §2.3):
 * se autoriza con la cookie del enlace o la sesión vía `mi_pedido`, nunca con
 * el correo; solo para el pago inicial pendiente de Mercado Pago; el monto y el
 * plazo salen del servidor.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  crearClienteAdmin: vi.fn(),
  getUser: vi.fn(),
  obtenerConfigCheckout: vi.fn(),
  crearPreferencia: vi.fn(),
  leerTokenPedido: vi.fn(),
  dentroDelLimite: vi.fn(),
  capturarError: vi.fn(),
}));

vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ origin: "https://tienda.test" }),
  cookies: async () => ({ get: () => undefined, set: vi.fn() }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: m.getUser } }) }));
// `obtenerUsuario` sale en null sin las variables públicas de Supabase (el proyecto contract no las carga).
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: async () => (await m.getUser()).data.user }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: m.crearClienteAdmin }));
vi.mock("@/lib/datos/pedidos", () => ({ obtenerConfigCheckout: m.obtenerConfigCheckout }));
vi.mock("@/lib/datos/version-esquema", () => ({ versionEsquema: vi.fn(), ESQUEMA_MINIMO: 36 }));
vi.mock("@/lib/pagos/mercadopago", () => ({
  mercadoPagoActivo: (c: { mercadoPagoActivo: boolean }) => c.mercadoPagoActivo,
  crearPreferencia: m.crearPreferencia,
}));
vi.mock("@/lib/acceso/cookie", () => ({ fijarCookieAcceso: vi.fn(), leerTokenPedido: m.leerTokenPedido, olvidarCookie: vi.fn() }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/errores/codigos", () => ({ mensajeDeError: (c: string) => `msg:${c}` }));
vi.mock("@/lib/seguridad/rate-limit", () => ({ dentroDelLimite: m.dentroDelLimite, ipDeCabeceras: async () => "1.2.3.4" }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import { iniciarPagoMercadoPagoAction } from "@/lib/datos/acciones-pedido";

const PEDIDO_MP = {
  numero: "SK-01023",
  estado: "pendiente_pago",
  pago: { concepto: "completo", tipo: "mercadopago", monto: 1050, vence_en: "2026-12-02T18:00:00Z" },
};

function fakeAdmin(miPedido: unknown) {
  const rpc = vi.fn(async (nombre: string) => (nombre === "mi_pedido" ? { data: miPedido, error: null } : { data: null, error: null }));
  const single = vi.fn(async () => ({ data: { email: "ana@ejemplo.com" }, error: null }));
  const from = vi.fn(() => ({ select: () => ({ eq: () => ({ single }) }) }));
  return { rpc, from };
}

let admin: ReturnType<typeof fakeAdmin>;
beforeEach(() => {
  for (const f of Object.values(m)) f.mockReset();
  admin = fakeAdmin(PEDIDO_MP);
  m.crearClienteAdmin.mockReturnValue(admin);
  m.obtenerConfigCheckout.mockResolvedValue({ mercadoPagoActivo: true });
  m.dentroDelLimite.mockResolvedValue(true);
  m.getUser.mockResolvedValue({ data: { user: null } });
  m.leerTokenPedido.mockResolvedValue("skp_abc");
  m.crearPreferencia.mockResolvedValue({ url: "https://mp/pago" });
});

describe("3h · iniciarPagoMercadoPagoAction", () => {
  it("con Mercado Pago apagado: no_configurado, sin leer el pedido", async () => {
    m.obtenerConfigCheckout.mockResolvedValue({ mercadoPagoActivo: false });
    expect(await iniciarPagoMercadoPagoAction("SK-01023")).toEqual({ estado: "no_configurado" });
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("sin cookie ni sesión: SIN_ACCESO, sin llamar a mi_pedido", async () => {
    m.leerTokenPedido.mockResolvedValue(null);
    expect(await iniciarPagoMercadoPagoAction("SK-01023")).toEqual({ estado: "error", error: "msg:SIN_ACCESO" });
    expect(admin.rpc).not.toHaveBeenCalledWith("mi_pedido", expect.anything());
  });

  it("token que no abre el pedido: SIN_ACCESO", async () => {
    admin = fakeAdmin(null);
    m.crearClienteAdmin.mockReturnValue(admin);
    expect(await iniciarPagoMercadoPagoAction("SK-01023")).toEqual({ estado: "error", error: "msg:SIN_ACCESO" });
  });

  it("pedido de transferencia o ya pagado: no crea preferencia", async () => {
    admin = fakeAdmin({ ...PEDIDO_MP, pago: { ...PEDIDO_MP.pago, tipo: "transferencia_manual" } });
    m.crearClienteAdmin.mockReturnValue(admin);
    expect((await iniciarPagoMercadoPagoAction("SK-01023")).estado).toBe("error");
    admin = fakeAdmin({ ...PEDIDO_MP, estado: "pagado", pago: null });
    m.crearClienteAdmin.mockReturnValue(admin);
    expect((await iniciarPagoMercadoPagoAction("SK-01023")).estado).toBe("error");
    expect(m.crearPreferencia).not.toHaveBeenCalled();
  });

  it("pedido de Mercado Pago cancelado o vencido (pago aún de MP): no crea preferencia", async () => {
    admin = fakeAdmin({ ...PEDIDO_MP, estado: "cancelado" });
    m.crearClienteAdmin.mockReturnValue(admin);
    expect((await iniciarPagoMercadoPagoAction("SK-01023")).estado).toBe("error");
    expect(m.crearPreferencia).not.toHaveBeenCalled();
  });

  it("por enlace: autoriza con el token y cobra el monto y el plazo del servidor", async () => {
    expect(await iniciarPagoMercadoPagoAction("SK-01023")).toEqual({ estado: "ok", url: "https://mp/pago" });
    expect(admin.rpc).toHaveBeenCalledWith("mi_pedido", { p_numero: "SK-01023", p_token: "skp_abc", p_auth_uid: null });
    expect(m.crearPreferencia).toHaveBeenCalledWith({
      numero: "SK-01023",
      descripcion: "Pedido SK-01023 · Saskesita",
      monto: 1050,
      email: "ana@ejemplo.com",
      baseUrl: "https://tienda.test",
      venceEn: "2026-12-02T18:00:00Z",
    });
  });

  it("por sesión (sin cookie): manda el uid de auth.getUser()", async () => {
    m.leerTokenPedido.mockResolvedValue(null);
    m.getUser.mockResolvedValue({ data: { user: { id: "u-1" } } });
    expect((await iniciarPagoMercadoPagoAction("SK-01023")).estado).toBe("ok");
    expect(admin.rpc).toHaveBeenCalledWith("mi_pedido", { p_numero: "SK-01023", p_token: null, p_auth_uid: "u-1" });
  });

  it("si crearPreferencia lanza por un corte de red: error visible, sin 500", async () => {
    m.crearPreferencia.mockRejectedValue(new Error("fetch failed"));
    expect((await iniciarPagoMercadoPagoAction("SK-01023")).estado).toBe("error");
    expect(m.capturarError).toHaveBeenCalledWith("pago.mp.iniciar_fallo", expect.any(Error), { numero: "SK-01023" });
  });
});

/**
 * 3h · Mercado Pago (decisión 9; mapa §2.3 y H5): se ofrece solo con el token
 * Y la bandera `mercadopago.activo`; la preferencia regresa a «Mi pedido»,
 * excluye OXXO y efectivo en cajero (no hay depósito ni OXXO, A.5) y caduca con
 * el plazo del pago.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ log: vi.fn() }));

import { crearPreferencia, mercadoPagoActivo } from "@/lib/pagos/mercadopago";

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("3h · mercadoPagoActivo", () => {
  it("token y bandera: sí", () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "TEST-123");
    expect(mercadoPagoActivo({ mercadoPagoActivo: true })).toBe(true);
  });
  it("token sin bandera: no", () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "TEST-123");
    expect(mercadoPagoActivo({ mercadoPagoActivo: false })).toBe(false);
  });
  it("bandera sin token: no", () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "");
    expect(mercadoPagoActivo({ mercadoPagoActivo: true })).toBe(false);
  });
});

describe("3h · crearPreferencia", () => {
  it("regresa a /pedido/<numero>, sin OXXO ni cajero y con caducidad", async () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "TEST-123");
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ init_point: "https://mp/real", sandbox_init_point: "https://mp/sandbox" }), { status: 201 }),
    );
    const r = await crearPreferencia({
      numero: "SK-01023",
      descripcion: "Pedido SK-01023 · Saskesita",
      monto: 1050,
      email: "ana@ejemplo.com",
      baseUrl: "https://saskesitashop.com.mx",
      venceEn: "2026-12-02T18:00:00.000Z",
    });
    expect(r).toEqual({ url: "https://mp/sandbox" });
    const cuerpo = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    const destino = "https://saskesitashop.com.mx/pedido/SK-01023";
    expect(cuerpo.back_urls).toEqual({ success: destino, failure: destino, pending: destino });
    expect(cuerpo.payment_methods.excluded_payment_types).toEqual([{ id: "ticket" }, { id: "atm" }]);
    expect(cuerpo.expires).toBe(true);
    expect(cuerpo.expiration_date_to).toBe("2026-12-02T18:00:00.000+00:00");
    expect(cuerpo.payer).toEqual({ email: "ana@ejemplo.com" });
    expect(cuerpo.notification_url).toBe("https://saskesitashop.com.mx/api/mercadopago/webhook");
  });

  it("sin correo ni vencimiento: no manda payer ni caducidad", async () => {
    vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "APP_USR-1");
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ init_point: "https://mp/real" }), { status: 201 }));
    const r = await crearPreferencia({ numero: "SK-1", descripcion: "x", monto: 10, email: null, baseUrl: "https://t", venceEn: null });
    expect(r).toEqual({ url: "https://mp/real" });
    const cuerpo = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(cuerpo.payer).toBeUndefined();
    expect(cuerpo.expires).toBeUndefined();
  });
});

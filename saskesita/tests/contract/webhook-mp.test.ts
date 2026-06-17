/**
 * Pruebas de CONTRATO del webhook de Mercado Pago (QA-07).
 *
 * No tocan la base de datos: mockean `verificarPago` (API de MP), el cliente
 * admin de Supabase y el logger, e invocan el handler POST real para verificar
 * cada rama de seguridad: firma HMAC, fail-closed sin secreto en producción,
 * moneda, monto re-leído del servidor, idempotencia y reintento (500) cuando la
 * confirmación falla (PAY-02).
 */
import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const { verificarPagoMock, crearClienteAdminMock } = vi.hoisted(() => ({
  verificarPagoMock: vi.fn(),
  crearClienteAdminMock: vi.fn(),
}));

vi.mock("@/lib/pagos/mercadopago", () => ({
  verificarPago: verificarPagoMock,
}));
vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: crearClienteAdminMock,
}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));

import { POST } from "@/app/api/mercadopago/webhook/route";

const SECRETO = "secreto-de-prueba";
const PAYMENT_ID = "123456789";
const REQUEST_ID = "req-abc";
const REFERENCIA = "SK-00001";

function firmar(dataId: string, ts: string, secret = SECRETO): string {
  const manifest = `id:${dataId.toLowerCase()};request-id:${REQUEST_ID};ts:${ts};`;
  return crypto.createHmac("sha256", secret).update(manifest).digest("hex");
}

/** Construye una petición falsa con lo que el handler realmente usa. */
function pedir(
  opts: {
    body?: unknown;
    firma?: string | null;
    requestId?: string | null;
  } = {},
): NextRequest {
  // PAY-03: el anti-replay exige un `ts` dentro de ±5 min del reloj del
  // servidor, así que usamos uno RECIENTE y firmamos con ese mismo `ts`.
  const ts = String(Math.floor(Date.now() / 1000));
  const firma =
    opts.firma === undefined
      ? `ts=${ts},v1=${firmar(PAYMENT_ID, ts)}`
      : opts.firma;
  const headers: Record<string, string> = {};
  if (firma) headers["x-signature"] = firma;
  const rid = opts.requestId === undefined ? REQUEST_ID : opts.requestId;
  if (rid) headers["x-request-id"] = rid;
  const body = opts.body ?? { type: "payment", data: { id: PAYMENT_ID } };
  return {
    json: async () => body,
    nextUrl: { searchParams: new URLSearchParams() },
    headers: { get: (k: string) => headers[k.toLowerCase()] ?? null },
  } as unknown as NextRequest;
}

/** Cliente admin falso: el pedido y el resultado de la RPC son configurables. */
function fakeAdmin(opts: {
  pago?: { monto: number; tipo: string; estado: string };
  rpc?: { data: unknown; error: unknown };
}) {
  const pago = opts.pago ?? {
    monto: 1100,
    tipo: "mercadopago",
    estado: "pendiente",
  };
  const rpc = vi
    .fn()
    .mockResolvedValue(opts.rpc ?? { data: { ok: true }, error: null });
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { id: "ped-1", pagos: [pago] },
            error: null,
          }),
        }),
      }),
      // PAY-02: el webhook registra cada notificación en `mp_eventos_webhook`.
      // El insert devuelve una promesa resuelta sin error para no romper el flujo.
      insert: async () => ({ data: null, error: null }),
    }),
    rpc,
  };
}

function pagoAprobadoMXN(monto = 1100) {
  verificarPagoMock.mockResolvedValue({
    aprobado: true,
    referencia: REFERENCIA,
    monto,
    moneda: "MXN",
  });
}

beforeEach(() => {
  vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", SECRETO);
  vi.stubEnv("NODE_ENV", "test");
  verificarPagoMock.mockReset();
  crearClienteAdminMock.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("webhook Mercado Pago · contrato", () => {
  it("firma válida + aprobado + MXN + monto suficiente → confirma (200)", async () => {
    pagoAprobadoMXN(1100);
    const admin = fakeAdmin({});
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith("confirmar_pago_externo", {
      p_numero: REFERENCIA,
      p_referencia: PAYMENT_ID,
    });
  });

  it("firma inválida → 200 y NO confirma", async () => {
    pagoAprobadoMXN();
    const admin = fakeAdmin({});
    crearClienteAdminMock.mockReturnValue(admin);

    // ts reciente (pasa el anti-replay PAY-03) pero v1 no coincide con el HMAC.
    const tsReciente = String(Math.floor(Date.now() / 1000));
    const res = await POST(pedir({ firma: `ts=${tsReciente},v1=deadbeef` }));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("firma invalida");
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("PAY-03: ts viejo (>5 min) con firma válida → 200 y NO confirma (anti-replay)", async () => {
    pagoAprobadoMXN();
    const admin = fakeAdmin({});
    crearClienteAdminMock.mockReturnValue(admin);

    // Manifest firmado correctamente pero con un ts de hace 10 min: el HMAC es
    // válido, así que solo el control anti-replay puede frenar esta notificación.
    const tsViejo = String(Math.floor(Date.now() / 1000) - 600);
    const firma = `ts=${tsViejo},v1=${firmar(PAYMENT_ID, tsViejo)}`;
    const res = await POST(pedir({ firma }));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("firma invalida");
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("falta el secreto EN PRODUCCIÓN → fail-closed, NO confirma", async () => {
    vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", "");
    vi.stubEnv("NODE_ENV", "production");
    pagoAprobadoMXN();
    const admin = fakeAdmin({});
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir({ firma: null }));
    expect(res.status).toBe(200);
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("moneda distinta de MXN → no confirma", async () => {
    verificarPagoMock.mockResolvedValue({
      aprobado: true,
      referencia: REFERENCIA,
      monto: 1100,
      moneda: "USD",
    });
    const admin = fakeAdmin({});
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("moneda invalida");
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("monto cobrado insuficiente → no confirma", async () => {
    pagoAprobadoMXN(1000); // el pedido espera 1100
    const admin = fakeAdmin({
      pago: { monto: 1100, tipo: "mercadopago", estado: "pendiente" },
    });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("monto insuficiente");
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("idempotencia: la RPC responde ya_aprobado → 200 OK", async () => {
    pagoAprobadoMXN();
    const admin = fakeAdmin({
      rpc: { data: { ok: true, ya_aprobado: true }, error: null },
    });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
  });

  it("PAY-02: la RPC devuelve { ok:false } → 500 para que MP reintente", async () => {
    pagoAprobadoMXN();
    const admin = fakeAdmin({
      rpc: { data: { ok: false, error: "PEDIDO_INEXISTENTE" }, error: null },
    });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(500);
  });

  it("PAY-02: error de transporte en la RPC → 500", async () => {
    pagoAprobadoMXN();
    const admin = fakeAdmin({
      rpc: { data: null, error: { message: "boom" } },
    });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(500);
  });

  it("notificación que no es de tipo 'payment' → ignorada (200) sin llamar a MP", async () => {
    const res = await POST(
      pedir({ body: { type: "merchant_order", data: { id: "x" } } }),
    );
    expect(res.status).toBe(200);
    expect(verificarPagoMock).not.toHaveBeenCalled();
  });
});

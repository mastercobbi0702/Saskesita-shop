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

const {
  verificarPagoMock,
  crearClienteAdminMock,
  correoActivoMock,
  enviarCorreoMock,
} = vi.hoisted(() => ({
  verificarPagoMock: vi.fn(),
  crearClienteAdminMock: vi.fn(),
  correoActivoMock: vi.fn(),
  enviarCorreoMock: vi.fn(),
}));

vi.mock("@/lib/pagos/mercadopago", () => ({
  verificarPago: verificarPagoMock,
}));
vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: crearClienteAdminMock,
}));
// Correo (Resend) mockeado: por defecto `correoActivo()` devuelve undefined
// (falsy), así que las pruebas previas conservan su comportamiento (sin correo).
vi.mock("@/lib/correo/resend", () => ({
  correoActivo: correoActivoMock,
  enviarCorreo: enviarCorreoMock,
}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));
// La observabilidad usa `server-only` + Sentry: la mockeamos para no cargarlos.
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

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
  /** Email del pedido; sin él, el webhook no debe intentar enviar correo. */
  email?: string;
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
            data: { id: "ped-1", email: opts.email, pagos: [pago] },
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
    estado: "approved",
    referencia: REFERENCIA,
    monto,
    montoReembolsado: null,
    moneda: "MXN",
  });
}

/** Pago NO aprobado con un estado dado (refunded/charged_back/cancelled). */
function pagoConEstado(
  estado: string,
  opts: { monto?: number; montoReembolsado?: number | null } = {},
) {
  verificarPagoMock.mockResolvedValue({
    aprobado: false,
    estado,
    referencia: REFERENCIA,
    monto: opts.monto ?? 1100,
    montoReembolsado: opts.montoReembolsado ?? null,
    moneda: "MXN",
  });
}

beforeEach(() => {
  vi.stubEnv("MERCADOPAGO_WEBHOOK_SECRET", SECRETO);
  vi.stubEnv("NODE_ENV", "test");
  verificarPagoMock.mockReset();
  crearClienteAdminMock.mockReset();
  correoActivoMock.mockReset();
  enviarCorreoMock.mockReset();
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

describe("webhook Mercado Pago · correo de pago confirmado (best-effort)", () => {
  const EMAIL_CLIENTE = "clienta@ejemplo.test";

  beforeEach(() => {
    // Correo configurado y funcional por defecto; cada caso ajusta lo suyo.
    correoActivoMock.mockReturnValue(true);
    enviarCorreoMock.mockResolvedValue({ ok: true });
  });

  it("confirmación exitosa con email en el pedido → dispara el correo de pago confirmado y responde 200", async () => {
    pagoAprobadoMXN(1100);
    const admin = fakeAdmin({ email: EMAIL_CLIENTE });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith("confirmar_pago_externo", {
      p_numero: REFERENCIA,
      p_referencia: PAYMENT_ID,
    });
    // El recibo va al email del pedido con la plantilla real (asunto y HTML
    // incluyen el número de pedido).
    expect(enviarCorreoMock).toHaveBeenCalledTimes(1);
    expect(enviarCorreoMock).toHaveBeenCalledWith({
      para: EMAIL_CLIENTE,
      asunto: expect.stringContaining(REFERENCIA),
      html: expect.stringContaining(REFERENCIA),
    });
  });

  it("best-effort: si el envío de correo LANZA, el webhook igual responde 200 (el pago ya quedó confirmado)", async () => {
    pagoAprobadoMXN(1100);
    enviarCorreoMock.mockRejectedValue(new Error("resend caído"));
    const admin = fakeAdmin({ email: EMAIL_CLIENTE });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("ok");
    // La confirmación del pago SÍ ocurrió antes del intento de correo.
    expect(admin.rpc).toHaveBeenCalledTimes(1);
  });

  it("pedido sin email → confirma el pago pero NO intenta enviar correo", async () => {
    pagoAprobadoMXN(1100);
    const admin = fakeAdmin({}); // sin email en el pedido
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledTimes(1);
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("correo desactivado (sin RESEND_API_KEY) → confirma el pago sin intentar enviar", async () => {
    pagoAprobadoMXN(1100);
    correoActivoMock.mockReturnValue(false);
    const admin = fakeAdmin({ email: EMAIL_CLIENTE });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledTimes(1);
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("si la confirmación falla (RPC error) NO se envía correo aunque haya email", async () => {
    pagoAprobadoMXN(1100);
    const admin = fakeAdmin({
      email: EMAIL_CLIENTE,
      rpc: { data: null, error: { message: "boom" } },
    });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(500);
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("D11: la clienta ya había cancelado (la RPC responde tardio) → 200 y NO manda «pago confirmado»", async () => {
    pagoAprobadoMXN(1100);
    for (const data of [
      { ok: true, tardio: true, compensacion_id: "c-1" },
      { ok: true, ya_aprobado: true, tardio: true },
    ]) {
      const admin = fakeAdmin({ email: EMAIL_CLIENTE, rpc: { data, error: null } });
      crearClienteAdminMock.mockReturnValue(admin);
      const res = await POST(pedir());
      expect(res.status).toBe(200);
    }
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  // ─────────────── C-016: fail-CLOSED sin service_role ───────────────
  it("C-016: pago aprobado sin service_role responde 500 (no 200), para que MP reintente", async () => {
    pagoAprobadoMXN();
    crearClienteAdminMock.mockReturnValue(null);

    const res = await POST(pedir());
    // Antes respondía 200 y el cobro se perdía; ahora 500 → MP reintenta.
    expect(res.status).toBe(500);
  });

  // ─────────────── C-008: reembolsos / contracargos ───────────────
  it("reembolso TOTAL revierte el pago (llama revertir_pago_externo) y responde 200", async () => {
    pagoConEstado("refunded", { monto: 1100, montoReembolsado: 1100 });
    const admin = fakeAdmin({ rpc: { data: { ok: true }, error: null } });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith(
      "revertir_pago_externo",
      expect.objectContaining({ p_numero: REFERENCIA }),
    );
  });

  it("contracargo (charged_back) también revierte el pago", async () => {
    pagoConEstado("charged_back");
    const admin = fakeAdmin({ rpc: { data: { ok: true }, error: null } });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith(
      "revertir_pago_externo",
      expect.anything(),
    );
  });

  it("reembolso PARCIAL NO revierte automáticamente (revisión manual) y responde 200", async () => {
    pagoConEstado("refunded", { monto: 1100, montoReembolsado: 400 });
    const admin = fakeAdmin({ rpc: { data: { ok: true }, error: null } });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(200);
    // No debe intentar revertir el pago: es un reembolso parcial.
    expect(admin.rpc).not.toHaveBeenCalledWith(
      "revertir_pago_externo",
      expect.anything(),
    );
  });

  it("si la reversión falla, responde 500 para que MP reintente", async () => {
    pagoConEstado("refunded", { monto: 1100, montoReembolsado: 1100 });
    const admin = fakeAdmin({ rpc: { data: { ok: false }, error: null } });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await POST(pedir());
    expect(res.status).toBe(500);
  });

  it("reembolso sin service_role responde 500 (no 200)", async () => {
    pagoConEstado("refunded");
    crearClienteAdminMock.mockReturnValue(null);

    const res = await POST(pedir());
    expect(res.status).toBe(500);
  });
});

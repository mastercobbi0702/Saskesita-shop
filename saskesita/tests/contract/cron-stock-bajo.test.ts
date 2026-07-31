/**
 * Pruebas de CONTRATO del cron de stock bajo (CLI-E).
 *
 * No tocan la base de datos: mockean el cliente admin de Supabase, el módulo
 * de correo (Resend), la config del checkout y el logger, e invocan el handler
 * GET real de `/api/cron/stock-bajo` para verificar cada rama: cierre total
 * sin CRON_SECRET (503), autorización Bearer (401), umbral por defecto en la
 * RPC y el envío best-effort del aviso interno por correo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `server-only` (en el guard de cron `autorizarCron`) no resuelve en el entorno
// de test: lo neutralizamos, igual que en rate-limit/webhook.
vi.mock("server-only", () => ({}));

const {
  crearClienteAdminMock,
  correoActivoMock,
  enviarCorreoMock,
  obtenerConfigCheckoutMock,
} = vi.hoisted(() => ({
  crearClienteAdminMock: vi.fn(),
  correoActivoMock: vi.fn(),
  enviarCorreoMock: vi.fn(),
  obtenerConfigCheckoutMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  crearClienteAdmin: crearClienteAdminMock,
}));
vi.mock("@/lib/correo/resend", () => ({
  correoActivo: correoActivoMock,
  enviarCorreo: enviarCorreoMock,
}));
vi.mock("@/lib/datos/pedidos", () => ({
  obtenerConfigCheckout: obtenerConfigCheckoutMock,
}));
vi.mock("@/lib/log", () => ({ log: vi.fn() }));

import { GET } from "@/app/api/cron/stock-bajo/route";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";

const SECRETO = "cron-secreto-de-prueba";
const EMAIL_TIENDA = "hola@saskesita.test";

/** Petición al endpoint del cron con (o sin) cabecera Authorization. */
function pedir(authorization?: string): Request {
  const headers: Record<string, string> = {};
  if (authorization !== undefined) headers.authorization = authorization;
  return new Request("http://localhost/api/cron/stock-bajo", { headers });
}

/** Cliente admin falso: solo expone la RPC, con resultado configurable. */
function fakeAdmin(rpc: { data: unknown; error: unknown }) {
  return { rpc: vi.fn().mockResolvedValue(rpc) };
}

/** Dos variantes en umbral, con la forma que devuelve `productos_stock_bajo`. */
const ITEMS_BAJOS = [
  { producto: "Peluche Gatito", variante: "Rosa", disponible: 1 },
  { producto: "Bolsa Kawaii", variante: null, disponible: 3 },
];

beforeEach(() => {
  vi.stubEnv("CRON_SECRET", SECRETO);
  crearClienteAdminMock.mockReset();
  correoActivoMock.mockReset();
  enviarCorreoMock.mockReset();
  obtenerConfigCheckoutMock.mockReset();
  // Valores por defecto del camino feliz; cada caso ajusta lo que necesita.
  correoActivoMock.mockReturnValue(true);
  enviarCorreoMock.mockResolvedValue({ ok: true });
  obtenerConfigCheckoutMock.mockResolvedValue({
    contacto: { email: EMAIL_TIENDA },
  });
});
afterEach(() => vi.unstubAllEnvs());

describe("cron stock bajo · contrato", () => {
  it("sin CRON_SECRET configurado → 503 y el endpoint queda cerrado", async () => {
    vi.stubEnv("CRON_SECRET", "");

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "CRON_SECRET no configurado" });
    // Cerrado de verdad: ni siquiera crea el cliente admin.
    expect(crearClienteAdminMock).not.toHaveBeenCalled();
  });

  it("sin cabecera Authorization → 401 no autorizado", async () => {
    const res = await GET(pedir());
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "no autorizado" });
    expect(crearClienteAdminMock).not.toHaveBeenCalled();
  });

  it("con Bearer de un secreto incorrecto → 401 no autorizado", async () => {
    const res = await GET(pedir("Bearer secreto-equivocado"));
    expect(res.status).toBe(401);
    expect(crearClienteAdminMock).not.toHaveBeenCalled();
  });

  it("autorizado pero sin service role (admin null) → 503", async () => {
    crearClienteAdminMock.mockReturnValue(null);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "service role no configurado" });
  });

  it("autorizado y sin variantes bajas → 200 { stock_bajo: 0, correo_enviado: false } y llama la RPC con el umbral por defecto", async () => {
    const admin = fakeAdmin({ data: [], error: null });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock_bajo: 0, correo_enviado: false });
    expect(admin.rpc).toHaveBeenCalledWith("productos_stock_bajo", {
      p_umbral: UMBRAL_STOCK_BAJO,
    });
    // Sin items no hay nada que avisar.
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("la RPC falla → 500 { error: 'consulta falló' }", async () => {
    const admin = fakeAdmin({ data: null, error: { message: "boom" } });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "consulta falló" });
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("hay variantes bajas + correo activo + email de contacto → envía el aviso y reporta correo_enviado: true", async () => {
    const admin = fakeAdmin({ data: ITEMS_BAJOS, error: null });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock_bajo: 2, correo_enviado: true });
    // El aviso interno va al correo de contacto de la tienda con la plantilla
    // real de stock bajo (asunto con el conteo y HTML con los productos).
    expect(enviarCorreoMock).toHaveBeenCalledTimes(1);
    expect(enviarCorreoMock).toHaveBeenCalledWith({
      para: EMAIL_TIENDA,
      asunto: expect.stringContaining("Stock bajo"),
      html: expect.stringContaining("Peluche Gatito"),
    });
  });

  it("hay variantes bajas pero la config no tiene email de contacto → no intenta enviar y correo_enviado: false", async () => {
    obtenerConfigCheckoutMock.mockResolvedValue({ contacto: { email: "  " } });
    const admin = fakeAdmin({ data: ITEMS_BAJOS, error: null });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock_bajo: 2, correo_enviado: false });
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("hay variantes bajas pero el correo está desactivado → no consulta la config ni envía", async () => {
    correoActivoMock.mockReturnValue(false);
    const admin = fakeAdmin({ data: ITEMS_BAJOS, error: null });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock_bajo: 2, correo_enviado: false });
    expect(obtenerConfigCheckoutMock).not.toHaveBeenCalled();
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });

  it("el envío de correo responde { ok: false } → el cron sigue en 200 con correo_enviado: false", async () => {
    enviarCorreoMock.mockResolvedValue({ ok: false });
    const admin = fakeAdmin({ data: ITEMS_BAJOS, error: null });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock_bajo: 2, correo_enviado: false });
  });

  it("best-effort: si leer la config LANZA, el cron no truena y responde 200", async () => {
    obtenerConfigCheckoutMock.mockRejectedValue(new Error("config caída"));
    const admin = fakeAdmin({ data: ITEMS_BAJOS, error: null });
    crearClienteAdminMock.mockReturnValue(admin);

    const res = await GET(pedir(`Bearer ${SECRETO}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stock_bajo: 2, correo_enviado: false });
    expect(enviarCorreoMock).not.toHaveBeenCalled();
  });
});

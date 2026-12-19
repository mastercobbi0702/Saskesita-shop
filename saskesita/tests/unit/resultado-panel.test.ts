/**
 * 3i · Resultado común de las Server Actions del panel (resultado-panel.ts).
 * Sin BD: se mockean `after`, el trabajador de correos y Sentry.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  after: vi.fn(),
  procesarAvisos: vi.fn(),
  capturarError: vi.fn(),
}));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: m.procesarAvisos }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));

import { mensajeDeError } from "@/lib/errores/codigos";
import {
  avisarDespues,
  codigoDeError,
  esPersonal,
  fallo,
  resolverRpc,
} from "@/lib/datos/resultado-panel";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("codigoDeError", () => {
  it("toma el código estable del mensaje de Postgres", () => {
    expect(codigoDeError("REVISION_CAMBIO")).toBe("REVISION_CAMBIO");
    expect(codigoDeError("falló: SIN_STOCK")).toBe("SIN_STOCK");
  });

  it("sin código devuelve ERROR_DESCONOCIDO", () => {
    expect(codigoDeError("")).toBe("ERROR_DESCONOCIDO");
    expect(codigoDeError(null)).toBe("ERROR_DESCONOCIDO");
    expect(codigoDeError("permission denied for view")).toBe("ERROR_DESCONOCIDO");
  });
});

describe("resolverRpc", () => {
  it("un error de la RPC se traduce con mensajeDeError", () => {
    expect(
      resolverRpc({ data: null, error: { message: "MONTO_INSUFICIENTE" } }),
    ).toEqual({
      ok: false,
      codigo: "MONTO_INSUFICIENTE",
      error: mensajeDeError("MONTO_INSUFICIENTE"),
    });
  });

  it("{ok:false, error} de la RPC también es un fallo", () => {
    expect(
      resolverRpc({ data: { ok: false, error: "CORREO_INVALIDO" }, error: null }),
    ).toEqual(fallo("CORREO_INVALIDO"));
  });

  it("TOPE_AMPLIACION dice cuántas horas quedan (la BD las manda como JSON en `details`)", () => {
    const con = (details?: string | null) =>
      resolverRpc({ data: null, error: { message: "TOPE_AMPLIACION", details } });
    // Forma real de 0036 (`jsonb_build_object('horas_restantes', n)::text`).
    expect(con('{"horas_restantes":68}')).toMatchObject({ ok: false, codigo: "TOPE_AMPLIACION" });
    // «ampliar 68 h más», no solo «68 h»: el texto general trae «168 h» y daría falso verde.
    expect(con('{"horas_restantes":68}')).toMatchObject({
      error: expect.stringContaining("ampliar 68 h más"),
    });
    expect(con('{"horas_restantes":0}')).toMatchObject({
      error: expect.stringContaining("ya llegó al tope"),
    });
    // Un entero suelto también se entiende.
    expect(con("68")).toMatchObject({ error: expect.stringContaining("ampliar 68 h más") });
    // Sin número no se inventa uno: cae al texto general de 3g.
    expect(con(null)).toEqual(fallo("TOPE_AMPLIACION"));
    expect(con("basura")).toEqual(fallo("TOPE_AMPLIACION"));
    expect(con('{"horas_restantes":-3}')).toEqual(fallo("TOPE_AMPLIACION"));
  });

  it("COMPROBANTE_EN_REVISION se traduce con el texto de 3g", () => {
    expect(
      resolverRpc({ data: null, error: { message: "COMPROBANTE_EN_REVISION" } }),
    ).toEqual(fallo("COMPROBANTE_EN_REVISION"));
  });

  it("B4 T8 · BONIFICACION_FUERA_DE_RANGO se traduce con su mensaje (del 20 % a lo pagado)", () => {
    expect(
      resolverRpc({ data: null, error: { message: "BONIFICACION_FUERA_DE_RANGO" } }),
    ).toEqual({
      ok: false,
      codigo: "BONIFICACION_FUERA_DE_RANGO",
      error: expect.stringContaining("al menos el 20 %"),
    });
    expect(m.capturarError).not.toHaveBeenCalled();
  });

  it("ya_revisado no es un fallo: la recarga muestra la ronda ya resuelta", () => {
    expect(
      resolverRpc({ data: { ok: false, ya_revisado: true }, error: null }).ok,
    ).toBe(true);
  });

  describe("códigos que no conoce (pendiente 3i n.º 1)", () => {
    it.each([
      "permission denied for function registrar_bonificacion_pedido",
      "Could not find the function public.reabrir_compensacion in the schema cache",
      "deadlock detected",
    ])("un error de la RPC sin código (%s) se registra y cae al genérico", (message) => {
      expect(resolverRpc({ data: null, error: { message } })).toEqual(fallo("ERROR_DESCONOCIDO"));
      expect(m.capturarError).toHaveBeenCalledTimes(1);
      expect(m.capturarError).toHaveBeenCalledWith(
        "panel.rpc.codigo_desconocido",
        expect.any(Error),
        { codigo: "ERROR_DESCONOCIDO" },
      );
    });

    it("un código con forma de código pero fuera de CODIGOS_ERROR (PGRST202) también se registra", () => {
      expect(resolverRpc({ data: null, error: { message: "PGRST202" } })).toEqual(fallo("PGRST202"));
      expect(m.capturarError).toHaveBeenCalledWith(
        "panel.rpc.codigo_desconocido",
        expect.any(Error),
        { codigo: "PGRST202" },
      );
    });

    it("{ok:false, error:'CODIGO_NUEVO'} en los datos se registra", () => {
      expect(
        resolverRpc({ data: { ok: false, error: "CODIGO_NUEVO" }, error: null }),
      ).toEqual(fallo("CODIGO_NUEVO"));
      expect(m.capturarError).toHaveBeenCalledTimes(1);
      expect(m.capturarError).toHaveBeenCalledWith(
        "panel.rpc.codigo_desconocido",
        expect.any(Error),
        { codigo: "CODIGO_NUEVO" },
      );
    });

    it("{ok:false} sin texto de error en los datos se registra como ERROR_DESCONOCIDO", () => {
      resolverRpc({ data: { ok: false }, error: null });
      expect(m.capturarError).toHaveBeenCalledWith(
        "panel.rpc.codigo_desconocido",
        expect.any(Error),
        { codigo: "ERROR_DESCONOCIDO" },
      );
    });

    it("un código conocido, TOPE_AMPLIACION, ya_revisado y el éxito no registran nada", () => {
      resolverRpc({ data: null, error: { message: "MONTO_INSUFICIENTE" } });
      resolverRpc({ data: null, error: { message: "TOPE_AMPLIACION", details: '{"horas_restantes":68}' } });
      resolverRpc({ data: { ok: false, error: "MONTO_INSUFICIENTE" }, error: null });
      resolverRpc({ data: { ok: false, ya_revisado: true }, error: null });
      resolverRpc({ data: { ok: true }, error: null });
      expect(m.capturarError).not.toHaveBeenCalled();
    });
  });

  it("devuelve los datos tal cual, también si son un número", () => {
    expect(resolverRpc({ data: { ok: true, vence_en: "x" }, error: null })).toEqual({
      ok: true,
      datos: { ok: true, vence_en: "x" },
    });
    expect(resolverRpc({ data: 3, error: null })).toEqual({ ok: true, datos: 3 });
  });
});

describe("esPersonal", () => {
  it("solo es true si la RPC devuelve true", async () => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: true, error: null })
      .mockResolvedValueOnce({ data: false, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "x" } });
    const sb = { rpc } as never;
    expect(await esPersonal(sb)).toBe(true);
    expect(await esPersonal(sb)).toBe(false);
    expect(await esPersonal(sb)).toBe(false);
    expect(rpc).toHaveBeenCalledWith("es_personal", {
      p_roles: ["administradora", "auxiliar"],
    });
  });
});

describe("avisarDespues", () => {
  it("deja el trabajador de correos para después de responder, acotado al pedido", async () => {
    m.procesarAvisos.mockResolvedValue({ enviados: 1, fallidos: 0 });
    avisarDespues("ped-1");
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.procesarAvisos).not.toHaveBeenCalled();
    await m.after.mock.calls[0][0]();
    expect(m.procesarAvisos).toHaveBeenCalledWith({ pedidoId: "ped-1" });
  });

  it("un fallo del trabajador se registra y no revienta", async () => {
    m.procesarAvisos.mockRejectedValue(new Error("caído"));
    avisarDespues("ped-2");
    await m.after.mock.calls[0][0]();
    expect(m.capturarError).toHaveBeenCalledWith(
      "panel.avisos.fallo",
      expect.any(Error),
      { pedidoId: "ped-2" },
    );
  });
});

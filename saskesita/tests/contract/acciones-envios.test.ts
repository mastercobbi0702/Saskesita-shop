/**
 * 3i · Contrato de las acciones de Envíos (spec §8.5): la matriz de logística, la
 * guía obligatoria para «Enviado», «solo guía» en enviado y en reparto, y ningún
 * correo directo (el trigger de avisos encola y `after()` dispara la bandeja).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  after: vi.fn(),
  enviarCorreo: vi.fn(),
  updateTag: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("next/cache", () => ({ updateTag: m.updateTag }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));
// Con el correo «activo», cualquier envío directo se notaría en `enviarCorreo`.
vi.mock("@/lib/correo/resend", () => ({ correoActivo: () => true, enviarCorreo: m.enviarCorreo }));

import {
  cambiarEstadoPedidoAction,
  guardarEnvioAction,
  registrarRegresoPaqueteAction,
} from "@/lib/datos/acciones-envios";
import { mensajeDeError } from "@/lib/errores/codigos";
import { clienteFalso } from "../helpers/panel-falso";
import type { EstadoPedido, MetodoPago } from "@/types/database";

const PEDIDO = "22222222-2222-4222-8222-222222222222";

/** Cliente falso: lee el pedido, dice si hay saldo de preventa y apunta los UPDATE y sus `.in()`. */
function cliente(opciones: {
  estado: EstadoPedido;
  metodo?: MetodoPago | null;
  saldoPendiente?: boolean;
  errorUpdate?: { message: string } | null;
  /** Filas que toca el UPDATE (0 = el pedido cambió de estado entre la lectura y la escritura). */
  filas?: number;
}) {
  const cambios: Record<string, unknown>[] = [];
  const condiciones: { columna: string; valores: unknown[] }[] = [];
  const from = vi.fn((tabla: string) => {
    if (tabla === "pedido_items") {
      const q = {
        select: () => q,
        eq: () => q,
        gt: () => q,
        limit: async () => ({ data: opciones.saldoPendiente ? [{ id: "i1" }] : [], error: null }),
      };
      return q;
    }
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { estado: opciones.estado, metodo_pago: opciones.metodo ?? "transferencia_manual" },
            error: null,
          }),
        }),
      }),
      update: (c: Record<string, unknown>) => {
        cambios.push(c);
        // Como el builder de PostgREST: `.eq()` se puede esperar directo o seguir con `.in()` y `.select()`.
        const resultado = {
          data: Array.from({ length: opciones.filas ?? 1 }, () => ({ id: PEDIDO })),
          error: opciones.errorUpdate ?? null,
        };
        const q = {
          eq: (columna: string, valor: unknown) => {
            condiciones.push({ columna, valores: [valor] });
            return q;
          },
          in: (columna: string, valores: unknown[]) => {
            condiciones.push({ columna, valores });
            return q;
          },
          select: () => q,
          then: (ok: (r: typeof resultado) => unknown, ko?: (e: unknown) => unknown) =>
            Promise.resolve(resultado).then(ok, ko),
        };
        return { eq: () => q };
      },
    };
  });
  return { from, cambios, condiciones };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "auxiliar", activo: true });
});

describe("cambiarEstadoPedidoAction", () => {
  it("avanza dentro de la matriz, avisa después y no manda correo directo", async () => {
    const sb = cliente({ estado: "pagado" });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_preparacion")).toEqual({ ok: true });
    expect(sb.cambios).toEqual([{ estado: "en_preparacion" }]);
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(m.after).toHaveBeenCalledTimes(1);
    expect(m.enviarCorreo).not.toHaveBeenCalled();
  });

  it("«Enviado» no es un botón suelto: exige la guía", async () => {
    const sb = cliente({ estado: "pagado" });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "enviado")).toMatchObject({
      ok: false,
      error: expect.stringContaining("guía"),
    });
    expect(sb.cambios).toEqual([]);
  });

  it("fuera de la matriz no escribe (cancelar y cobrar van por RPC)", async () => {
    for (const [estado, hacia] of [
      ["pagado", "cancelado"],
      ["en_reparto", "enviado"],
      ["pendiente_pago", "pagado"],
      ["entregado", "preventa_anticipo"],
    ] as const) {
      const sb = cliente({ estado });
      m.createClient.mockResolvedValue(sb);
      expect(await cambiarEstadoPedidoAction(PEDIDO, hacia)).toMatchObject({ ok: false });
      expect(sb.cambios).toEqual([]);
    }
  });

  it("pagado → entregado solo con contra entrega", async () => {
    const transferencia = cliente({ estado: "pagado" });
    m.createClient.mockResolvedValue(transferencia);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "entregado")).toMatchObject({ ok: false });
    expect(transferencia.cambios).toEqual([]);

    const ce = cliente({ estado: "pagado", metodo: "contra_entrega" });
    m.createClient.mockResolvedValue(ce);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "entregado")).toEqual({ ok: true });
    expect(ce.cambios).toEqual([{ estado: "entregado" }]);
  });

  it("no prepara un pedido con saldo de preventa sin liquidar", async () => {
    const sb = cliente({ estado: "pagado", saldoPendiente: true });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_preparacion")).toMatchObject({
      ok: false,
      error: expect.stringContaining("saldo de preventa"),
    });
    expect(sb.cambios).toEqual([]);
  });

  it("un rechazo de la BD vuelve con el mensaje de su código", async () => {
    m.createClient.mockResolvedValue(cliente({ estado: "pagado", errorUpdate: { message: "TRANSICION_SOLO_POR_RPC" } }));
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_preparacion")).toEqual({
      ok: false,
      error: "Ese cambio de estado se hace con su botón propio.",
    });
    expect(m.after).not.toHaveBeenCalled();
  });

  // B7-bis T7 (P4/10): dos personas con el mismo pedido abierto.
  it("con la pantalla vieja (el pedido ya no está en el estado que vio) no escribe y dice que cambió", async () => {
    const sb = cliente({ estado: "entregado" });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_reparto", "enviado")).toEqual({
      ok: false,
      error: "El pedido cambió de estado; recarga la página.",
    });
    expect(sb.cambios).toEqual([]);
    expect(m.after).not.toHaveBeenCalled();
  });

  it("si otra persona ya lo dejó en ese mismo estado, no es un error", async () => {
    const sb = cliente({ estado: "entregado" });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "entregado", "enviado")).toEqual({ ok: true });
    expect(sb.cambios).toEqual([]);
  });

  it("la escritura queda condicionada al estado leído: si otra la ganó entre la lectura y el UPDATE, dice que cambió", async () => {
    const sb = cliente({ estado: "enviado" });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_reparto", "enviado")).toEqual({ ok: true });
    expect(sb.condiciones).toEqual([{ columna: "estado", valores: ["enviado"] }]);

    vi.clearAllMocks();
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "auxiliar", activo: true });
    const tarde = cliente({ estado: "enviado", filas: 0 });
    m.createClient.mockResolvedValue(tarde);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_reparto", "enviado")).toEqual({
      ok: false,
      error: "El pedido cambió de estado; recarga la página.",
    });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("sin personal activo no lee ni escribe", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Almacén", rol: "almacen", activo: true });
    const sb = cliente({ estado: "pagado" });
    m.createClient.mockResolvedValue(sb);
    expect(await cambiarEstadoPedidoAction(PEDIDO, "en_preparacion")).toEqual({ ok: false, error: "No autorizado." });
    expect(sb.from).not.toHaveBeenCalled();
  });
});

describe("guardarEnvioAction", () => {
  it("en pagado o en preparación guarda la guía y marca enviado", async () => {
    for (const estado of ["pagado", "en_preparacion"] as const) {
      const sb = cliente({ estado });
      m.createClient.mockResolvedValue(sb);
      expect(await guardarEnvioAction(PEDIDO, "estafeta", "  G-1  ")).toEqual({ ok: true });
      expect(sb.cambios).toEqual([{ paqueteria: "estafeta", guia_tracking: "G-1", estado: "enviado" }]);
      // B7-bis T7 (P4/10): marcar enviado también queda condicionado al estado leído.
      expect(sb.condiciones).toEqual([{ columna: "estado", valores: [estado] }]);
    }
    expect(m.enviarCorreo).not.toHaveBeenCalled();
    expect(m.after).toHaveBeenCalledTimes(2);
  });

  // B7-bis T7 (P4/10): dos personas capturan la guía a la vez, o una cancela mientras la otra la
  // captura. Las dos leyeron «pagado»; la que llega tarde no pisa la guía de la otra ni recibe
  // «Ese cambio de estado se hace con su botón propio.».
  it("marcar enviado: si otra persona lo movió entre la lectura y el UPDATE, no escribe encima y dice que cambió", async () => {
    const sb = cliente({ estado: "pagado", filas: 0 });
    m.createClient.mockResolvedValue(sb);
    expect(await guardarEnvioAction(PEDIDO, "estafeta", "G-1", "pagado")).toEqual({
      ok: false,
      error: "El pedido cambió de estado; recarga la página.",
    });
    expect(sb.condiciones).toEqual([{ columna: "estado", valores: ["pagado"] }]);
    expect(m.after).not.toHaveBeenCalled();
  });

  it("en enviado o en reparto solo corrige paquetería y guía (el estado no se mueve)", async () => {
    for (const estado of ["enviado", "en_reparto"] as const) {
      const sb = cliente({ estado });
      m.createClient.mockResolvedValue(sb);
      expect(await guardarEnvioAction(PEDIDO, "fedex", "G-2")).toEqual({ ok: true });
      expect(sb.cambios).toEqual([{ paqueteria: "fedex", guia_tracking: "G-2" }]);
    }
  });

  it("solo corregir la guía queda condicionado al estado: no pisa un pedido que ya salió de enviado o en reparto (pendiente 3i n.º 5)", async () => {
    for (const estado of ["enviado", "en_reparto"] as const) {
      const sb = cliente({ estado });
      m.createClient.mockResolvedValue(sb);
      await guardarEnvioAction(PEDIDO, "fedex", "G-2");
      expect(sb.condiciones).toEqual([{ columna: "estado", valores: ["enviado", "en_reparto"] }]);
    }
  });

  it("si el pedido cambió de estado antes de escribir, no dice éxito ni avisa (el UPDATE no tocó filas)", async () => {
    const sb = cliente({ estado: "enviado", filas: 0 });
    m.createClient.mockResolvedValue(sb);
    expect(await guardarEnvioAction(PEDIDO, "fedex", "G-2")).toEqual({
      ok: false,
      error: "El pedido cambió de estado; recarga la página.",
    });
    expect(m.after).not.toHaveBeenCalled();
  });

  it("con la pantalla vieja (el pedido ya no está en el estado que vio) dice que cambió, no que «todavía no se puede»", async () => {
    const sb = cliente({ estado: "entregado" });
    m.createClient.mockResolvedValue(sb);
    expect(await guardarEnvioAction(PEDIDO, "fedex", "G-2", "enviado")).toEqual({
      ok: false,
      error: "El pedido cambió de estado; recarga la página.",
    });
    expect(sb.cambios).toEqual([]);
  });

  it("en otros estados no se envía nada", async () => {
    for (const estado of ["pendiente_pago", "por_validar", "preventa_anticipo", "entregado", "cancelado"] as const) {
      const sb = cliente({ estado });
      m.createClient.mockResolvedValue(sb);
      expect(await guardarEnvioAction(PEDIDO, "correos", "G-3")).toEqual({
        ok: false,
        error: "Este pedido todavía no se puede enviar.",
      });
      expect(sb.cambios).toEqual([]);
    }
  });

  it("exige guía, paquetería válida y saldo liquidado", async () => {
    const sb = cliente({ estado: "pagado" });
    m.createClient.mockResolvedValue(sb);
    expect(await guardarEnvioAction(PEDIDO, "estafeta", "   ")).toMatchObject({ ok: false, error: "Captura el número de guía." });
    expect(await guardarEnvioAction(PEDIDO, "dhl" as never, "G-4")).toMatchObject({ ok: false, error: "Paquetería no válida." });
    const conSaldo = cliente({ estado: "pagado", saldoPendiente: true });
    m.createClient.mockResolvedValue(conSaldo);
    expect(await guardarEnvioAction(PEDIDO, "estafeta", "G-4")).toMatchObject({
      ok: false,
      error: expect.stringContaining("saldo de preventa"),
    });
    expect(sb.cambios).toEqual([]);
    expect(conSaldo.cambios).toEqual([]);
  });

  it("corregir la guía de un enviado no exige saldo liquidado (T14 con la preventa ya cancelada)", async () => {
    const sb = cliente({ estado: "enviado", saldoPendiente: true });
    m.createClient.mockResolvedValue(sb);
    expect(await guardarEnvioAction(PEDIDO, "estafeta", "G-5")).toEqual({ ok: true });
  });
});

/**
 * B4 T2 (0048 §2.3, D11): «Paquete por volver». Lo registra quien recibe el
 * paquete (administradora, auxiliar o almacén); la caché de la tienda se
 * invalida con `updateTag` (R10) solo si volvieron piezas al inventario.
 */
describe("registrarRegresoPaqueteAction (B4 T2)", () => {
  const ENTRADA = { pedidoId: PEDIDO, volvio: true, nota: "  Volvió por Estafeta  " };

  it("«Ya volvió»: llama la RPC con la nota limpia e invalida la caché de la tienda", async () => {
    const sb = clienteFalso({
      registrar_regreso_paquete: { data: { ok: true, ya_registrado: false, volvio: true, piezas: 2 }, error: null },
    });
    m.createClient.mockResolvedValue(sb);

    const r = await registrarRegresoPaqueteAction(ENTRADA);

    expect(r).toEqual({ ok: true, datos: { ok: true, ya_registrado: false, volvio: true, piezas: 2 } });
    expect(m.exigirMismoOrigen).toHaveBeenCalledTimes(1);
    expect(sb.rpc).toHaveBeenCalledWith("es_personal", { p_roles: ["administradora", "auxiliar", "almacen"] });
    expect(sb.rpc).toHaveBeenCalledWith("registrar_regreso_paquete", {
      p_pedido_id: PEDIDO,
      p_volvio: true,
      p_nota: "Volvió por Estafeta",
    });
    expect(m.updateTag).toHaveBeenCalledWith("productos");
    expect(m.enviarCorreo).not.toHaveBeenCalled();
  });

  it("«No volvió» (o ya registrado) no mueve el inventario: no invalida la caché", async () => {
    for (const data of [
      { ok: true, ya_registrado: false, volvio: false, piezas: 0 },
      { ok: true, ya_registrado: true },
    ]) {
      m.createClient.mockResolvedValue(clienteFalso({ registrar_regreso_paquete: { data, error: null } }));
      expect(await registrarRegresoPaqueteAction({ ...ENTRADA, volvio: false })).toEqual({ ok: true, datos: data });
    }
    expect(m.updateTag).not.toHaveBeenCalled();
  });

  it("sin el rol no llega a la RPC", async () => {
    const sb = clienteFalso({ es_personal: { data: false, error: null } });
    m.createClient.mockResolvedValue(sb);
    expect(await registrarRegresoPaqueteAction(ENTRADA)).toEqual({
      ok: false,
      codigo: "ROL_INSUFICIENTE",
      error: mensajeDeError("ROL_INSUFICIENTE"),
    });
    expect(sb.rpc).not.toHaveBeenCalledWith("registrar_regreso_paquete", expect.anything());
  });

  it("una nota de menos de 5 o más de 300 letras no llega a la RPC", async () => {
    for (const nota of ["", "  ok  ", "x".repeat(301)]) {
      const sb = clienteFalso();
      m.createClient.mockResolvedValue(sb);
      // B4 T13: el código dice qué falló (la nota), no «Elige un motivo de la lista».
      expect(await registrarRegresoPaqueteAction({ ...ENTRADA, nota })).toEqual({
        ok: false,
        codigo: "NOTA_REGRESO_INVALIDA",
        error: "Escribe qué pasó con el paquete (de 5 a 300 letras).",
      });
      expect(sb.rpc).not.toHaveBeenCalledWith("registrar_regreso_paquete", expect.anything());
    }
  });

  it("traduce REGRESO_NO_PENDIENTE a su mensaje y no invalida", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ registrar_regreso_paquete: { data: null, error: { message: "REGRESO_NO_PENDIENTE" } } }),
    );
    expect(await registrarRegresoPaqueteAction(ENTRADA)).toEqual({
      ok: false,
      codigo: "REGRESO_NO_PENDIENTE",
      error: mensajeDeError("REGRESO_NO_PENDIENTE"),
    });
    expect(m.updateTag).not.toHaveBeenCalled();
  });
});

/**
 * 3j · Contrato de las acciones de devoluciones (acciones-devoluciones.ts).
 * Sin BD: número de pedido normalizado, argumentos de cada RPC, renglones
 * cancelados fuera, reingreso que invalida el catálogo y avisos con after().
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  revalidateTag: vi.fn(),
  after: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("next/cache", () => ({ revalidateTag: m.revalidateTag }));
vi.mock("next/server", () => ({ after: m.after }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import {
  buscarPedidoDevolucionAction,
  marcarDevolucionEnviadaAction,
  marcarDevolucionRecibidaAction,
  rechazarDevolucionAction,
  registrarDevolucionAction,
} from "@/lib/datos/acciones-devoluciones";
import { clienteFalso } from "../helpers/panel-falso";

const PEDIDO = "22222222-2222-4222-8222-222222222222";
const DEV = "44444444-4444-4444-8444-444444444444";
const ITEM = "55555555-5555-4555-8555-555555555555";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("buscarPedidoDevolucionAction", () => {
  it("un número que no es de pedido no consulta la BD", async () => {
    expect(await buscarPedidoDevolucionAction("hola")).toMatchObject({ ok: false, codigo: "PEDIDO_INEXISTENTE" });
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it("devuelve los renglones vivos del pedido", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({}, {
        pedidos: {
          id: PEDIDO,
          numero: "SK-01023",
          estado: "entregado",
          pedido_items: [
            { id: ITEM, producto_nombre: "Figura Kuromi", variante_desc: "Única", cantidad: 1, cancelado_en: null },
            { id: "otro", producto_nombre: "Llavero", variante_desc: null, cantidad: 2, cancelado_en: "2026-11-01T00:00:00Z" },
          ],
        },
      }),
    );
    expect(await buscarPedidoDevolucionAction("#1023")).toEqual({
      ok: true,
      datos: {
        pedidoId: PEDIDO,
        numero: "SK-01023",
        estado: "entregado",
        renglones: [{ id: ITEM, descripcion: "Figura Kuromi · Única", cantidad: 1 }],
      },
    });
  });

  it("si no existe lo dice sin más datos", async () => {
    m.createClient.mockResolvedValue(clienteFalso());
    expect(await buscarPedidoDevolucionAction("SK-09999")).toMatchObject({ ok: false, codigo: "PEDIDO_INEXISTENTE" });
  });
});

describe("registrar, enviada, recibida y rechazar", () => {
  it("registrar manda null si no se eligieron piezas y devuelve el id", async () => {
    const sb = clienteFalso({ registrar_devolucion_panel: { data: DEV, error: null } });
    m.createClient.mockResolvedValue(sb);
    const r = await registrarDevolucionAction({
      pedidoId: PEDIDO,
      tipo: "revocacion",
      origen: "whatsapp",
      avisadoEn: "2026-11-27T17:30:00.000Z",
      itemIds: [],
      nota: "  Me escribió por WhatsApp  ",
    });
    expect(r).toEqual({ ok: true, datos: DEV });
    expect(sb.rpc).toHaveBeenCalledWith("registrar_devolucion_panel", {
      p_pedido_id: PEDIDO,
      p_tipo: "revocacion",
      p_origen: "whatsapp",
      p_avisado_en: "2026-11-27T17:30:00.000Z",
      p_item_ids: null,
      p_nota: "Me escribió por WhatsApp",
    });
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("enviada sin guía manda null", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await marcarDevolucionEnviadaAction({
      devolucionId: DEV,
      pedidoId: PEDIDO,
      guia: "  ",
      enviadoEn: "2026-11-27T17:30:00.000Z",
    });
    expect(sb.rpc).toHaveBeenCalledWith("marcar_devolucion_enviada", {
      p_devolucion_id: DEV,
      p_guia: null,
      p_enviado_en: "2026-11-27T17:30:00.000Z",
    });
  });

  it("recibida invalida el catálogo (reingreso) y manda el punto si fue en persona", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    const r = await marcarDevolucionRecibidaAction({
      devolucionId: DEV,
      pedidoId: PEDIDO,
      nota: "Llegó completa",
      puntoEntrega: "Zócalo de Acapulco",
    });
    expect(r.ok).toBe(true);
    expect(sb.rpc).toHaveBeenCalledWith("marcar_devolucion_recibida", {
      p_devolucion_id: DEV,
      p_nota: "Llegó completa",
      p_punto_entrega: "Zócalo de Acapulco",
    });
    expect(m.revalidateTag).toHaveBeenCalledWith("productos", "max");
    expect(m.after).toHaveBeenCalledTimes(1);
  });

  it("un error de la BD no invalida nada", async () => {
    m.createClient.mockResolvedValue(
      clienteFalso({ marcar_devolucion_recibida: { data: { ok: false, error: "DEVOLUCION_NO_RECIBIBLE" }, error: null } }),
    );
    const r = await marcarDevolucionRecibidaAction({ devolucionId: DEV, pedidoId: PEDIDO, nota: "x", puntoEntrega: null });
    expect(r).toMatchObject({ ok: false, codigo: "DEVOLUCION_NO_RECIBIBLE" });
    expect(m.revalidateTag).not.toHaveBeenCalled();
    expect(m.after).not.toHaveBeenCalled();
  });

  it("rechazar manda el motivo de la lista cerrada", async () => {
    const sb = clienteFalso();
    m.createClient.mockResolvedValue(sb);
    await rechazarDevolucionAction({ devolucionId: DEV, pedidoId: PEDIDO, motivo: "pieza_usada", nota: "Tiene marcas de uso" });
    expect(sb.rpc).toHaveBeenCalledWith("rechazar_devolucion", {
      p_devolucion_id: DEV,
      p_motivo: "pieza_usada",
      p_nota: "Tiene marcas de uso",
    });
  });
});

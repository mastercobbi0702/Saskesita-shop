/**
 * 3k · `cobroPendiente` de la bandeja de Envíos mira `cerrado_en`: un pago
 * pendiente pero cerrado (vencido o archivado) no es un cobro por hacer, y el
 * filtro «contra entrega» tampoco lo trae.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));

import { listarPedidosEnvio } from "@/lib/datos/envios-admin";

type Pago = { estado: string; cerrado_en: string | null };

function fila(id: string, pagos: Pago[]) {
  return {
    id,
    numero: `SK-${id}`,
    email: "clienta@ejemplo.test",
    es_invitado: false,
    estado: "pagado",
    total: 100,
    metodo_pago: "contra_entrega",
    paqueteria: null,
    guia_tracking: null,
    guia_existencia: null,
    direccion_envio: null,
    creado_en: "2026-12-01T10:00:00Z",
    pedido_items: [],
    pagos,
  };
}

/** Consulta encadenable que registra cada llamada y responde `filas` al esperarla. */
function consultaFalsa(filas: unknown[]) {
  const llamadas: { metodo: string; args: unknown[] }[] = [];
  const consulta: Record<string, unknown> = {};
  for (const metodo of ["select", "order", "range", "in", "eq", "is"]) {
    consulta[metodo] = (...args: unknown[]) => {
      llamadas.push({ metodo, args });
      return consulta;
    };
  }
  consulta.then = (resolver: (r: unknown) => unknown) => resolver({ data: filas, error: null, count: filas.length });
  m.createClient.mockResolvedValue({ from: () => consulta });
  return llamadas;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listarPedidosEnvio · cobroPendiente", () => {
  it("lee cerrado_en de los pagos", async () => {
    const llamadas = consultaFalsa([]);
    await listarPedidosEnvio();
    const seleccion = String(llamadas.find((l) => l.metodo === "select")?.args[0]);
    expect(seleccion).toMatch(/pagos\(estado, cerrado_en\)/);
  });

  it("solo cuenta un pago pendiente que sigue abierto", async () => {
    consultaFalsa([
      fila("1", [{ estado: "pendiente", cerrado_en: null }]),
      fila("2", [{ estado: "pendiente", cerrado_en: "2026-12-01T00:00:00Z" }]),
      fila("3", [{ estado: "aprobado", cerrado_en: null }]),
      fila("4", [
        { estado: "pendiente", cerrado_en: "2026-12-01T00:00:00Z" },
        { estado: "pendiente", cerrado_en: null },
      ]),
    ]);
    const { filas } = await listarPedidosEnvio();
    expect(filas.map((f) => f.cobroPendiente)).toEqual([true, false, false, true]);
  });

  it("el filtro contra_entrega también pide que el pago no esté cerrado", async () => {
    const llamadas = consultaFalsa([]);
    await listarPedidosEnvio("contra_entrega");
    expect(llamadas).toContainEqual({ metodo: "eq", args: ["pagos.estado", "pendiente"] });
    expect(llamadas).toContainEqual({ metodo: "is", args: ["pagos.cerrado_en", null] });
  });
});

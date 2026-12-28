/**
 * D3 · Filtro «Sin entregar» de Envíos: la base (enviados_sin_entregar_panel, 0051 §5) dice cuáles son y en
 * qué orden; listarPedidosEnvio solo pagina. Pide a `pedidos` solo los de la página, los deja en el orden de
 * la base aunque PostgREST los devuelva en otro, y el total es el de los atorados. Si la base falla (la
 * función no existe porque el SQL no se aplicó, o ROL_INSUFICIENTE), lanza: la página de error lo dice, en vez
 * de una lista vacía que contradiga la tarjeta de «Hoy».
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));

import { listarPedidosEnvio } from "@/lib/datos/envios-admin";

function fila(id: string) {
  return {
    id,
    numero: `SK-${id}`,
    email: "clienta@saskesita.test",
    es_invitado: false,
    estado: "enviado",
    total: 100,
    metodo_pago: "transferencia_manual",
    paqueteria: "estafeta",
    guia_tracking: `GUIA-${id}`,
    guia_existencia: null,
    direccion_envio: null,
    creado_en: "2026-11-01T10:00:00Z",
    pedido_items: [],
    pagos: [],
  };
}

/** `atorados` = lo que responde la RPC; `pedidos` responde las filas de los ids que se le piden, al revés. */
function baseFalsa(atorados: string[], error: unknown = null) {
  const pedidos: unknown[][] = [];
  const consulta: Record<string, unknown> = {
    select: () => consulta,
    in: (_col: string, ids: string[]) => {
      pedidos.push(ids);
      consulta.then = (ok: (r: unknown) => unknown) => ok({ data: [...ids].reverse().map(fila), error: null });
      return consulta;
    },
  };
  const rpc = vi.fn(async () => ({
    data: error ? null : atorados.map((id, i) => ({ pedido_id: id, enviado_en: `2026-10-${String(i + 1).padStart(2, "0")}T12:00:00Z` })),
    error,
  }));
  m.createClient.mockResolvedValue({ rpc, from: () => consulta });
  return { rpc, pedidos };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("listarPedidosEnvio · sin_entregar", () => {
  it("lee la lista de la base y deja la página en su orden, con el total de los atorados", async () => {
    const { rpc, pedidos } = baseFalsa(["a", "b", "c", "d", "e"]);
    const { filas, total } = await listarPedidosEnvio("sin_entregar", 1, 2);
    expect(rpc).toHaveBeenCalledWith("enviados_sin_entregar_panel");
    expect(pedidos).toEqual([["c", "d"]]);
    expect(filas.map((f) => f.id)).toEqual(["c", "d"]);
    expect(total).toBe(5);
  });

  it("una página después de la última sale vacía sin pedir pedidos, con el total", async () => {
    const { pedidos } = baseFalsa(["a", "b"]);
    expect(await listarPedidosEnvio("sin_entregar", 3, 2)).toEqual({ filas: [], total: 2 });
    expect(pedidos).toEqual([]);
  });

  it("si la base lo niega (ROL_INSUFICIENTE), lanza en vez de mostrarla vacía", async () => {
    baseFalsa([], { code: "P0001", message: "ROL_INSUFICIENTE" });
    await expect(listarPedidosEnvio("sin_entregar")).rejects.toThrow(/enviados_sin_entregar_panel: P0001 ROL_INSUFICIENTE/);
  });

  it("si la función no existe (el SQL sin aplicar), lanza en vez de mostrarla vacía", async () => {
    baseFalsa([], { code: "PGRST202", message: "Could not find the function public.enviados_sin_entregar_panel" });
    await expect(listarPedidosEnvio("sin_entregar")).rejects.toThrow(/enviados_sin_entregar_panel: PGRST202/);
  });
});

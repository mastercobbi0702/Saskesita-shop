/**
 * 3i · `obtenerPedido`: un error de lectura NO es «no existe» (la página de
 * error, no un 404); solo «sin fila» y el uuid mal escrito dan `null`.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const respuesta = vi.hoisted(() => ({ valor: { data: null, error: null } as { data: unknown; error: { code?: string; message: string } | null } }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => respuesta.valor }) }) }),
  }),
}));

import { obtenerPedido } from "@/lib/datos/admin";

describe("obtenerPedido", () => {
  beforeEach(() => {
    respuesta.valor = { data: null, error: null };
  });

  it("devuelve el pedido cuando existe", async () => {
    respuesta.valor = { data: { id: "p1" }, error: null };
    await expect(obtenerPedido("p1")).resolves.toEqual({ id: "p1" });
  });

  it("devuelve null cuando no hay fila o el uuid está mal escrito", async () => {
    await expect(obtenerPedido("p1")).resolves.toBeNull();
    respuesta.valor = { data: null, error: { code: "22P02", message: "invalid input syntax for type uuid" } };
    await expect(obtenerPedido("abc")).resolves.toBeNull();
  });

  it("lanza cuando la lectura falla (no lo confunde con «no existe»)", async () => {
    respuesta.valor = { data: null, error: { code: "PGRST301", message: "JWT expired" } };
    await expect(obtenerPedido("p1")).rejects.toThrow("obtenerPedido: JWT expired");
  });
});

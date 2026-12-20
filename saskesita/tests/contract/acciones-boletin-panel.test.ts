/**
 * B6 T4 · Contrato de `darDeBajaSuscriptorAction` (E/P-07, la vía «o
 * escribiéndonos» del Aviso §6): la administradora borra a una persona de la
 * lista desde el panel. Sin BD.
 *  - revisa el origen antes que nada;
 *  - solo la administradora (el resto del personal no ve la lista);
 *  - borra con la sesión (RLS `suscriptores_borra_administradora`) y dice si ya
 *    no estaba.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({
  createClient: vi.fn(),
  exigirMismoOrigen: vi.fn(),
  obtenerUsuarioAdmin: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: m.createClient }));
vi.mock("@/lib/seguridad/origen", () => ({ exigirMismoOrigen: m.exigirMismoOrigen }));
vi.mock("@/lib/auth/roles", () => ({ obtenerUsuarioAdmin: m.obtenerUsuarioAdmin }));

import { darDeBajaSuscriptorAction } from "@/lib/datos/acciones-boletin-panel";

const ID = "3f1c2b8a-9d4e-4f6a-8b7c-1a2b3c4d5e6f";

/** Sesión falsa: `from(t).delete().eq(c, v).select(cols)` responde `respuesta`. */
function sesion(respuesta: { data: unknown; error: { message: string } | null }) {
  const llamadas: unknown[][] = [];
  const consulta = {
    delete: vi.fn(() => consulta),
    eq: vi.fn((...a: unknown[]) => {
      llamadas.push(["eq", ...a]);
      return consulta;
    }),
    select: vi.fn(async (...a: unknown[]) => {
      llamadas.push(["select", ...a]);
      return respuesta;
    }),
  };
  const from = vi.fn(() => consulta);
  m.createClient.mockResolvedValue({ from });
  return { from, consulta, llamadas };
}

beforeEach(() => {
  vi.clearAllMocks();
  m.exigirMismoOrigen.mockResolvedValue(undefined);
  m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: true });
});

describe("darDeBajaSuscriptorAction", () => {
  it("con un origen ajeno lanza ORIGEN_INVALIDO y no borra", async () => {
    m.exigirMismoOrigen.mockRejectedValueOnce(new Error("ORIGEN_INVALIDO"));
    const { from } = sesion({ data: [{ id: ID }], error: null });
    await expect(darDeBajaSuscriptorAction(ID)).rejects.toThrow("ORIGEN_INVALIDO");
    expect(from).not.toHaveBeenCalled();
  });

  it("una auxiliar no puede dar de baja", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Aux", rol: "auxiliar", activo: true });
    const { from } = sesion({ data: [{ id: ID }], error: null });
    expect(await darDeBajaSuscriptorAction(ID)).toEqual({
      ok: false,
      error: "No tienes permiso para esta acción.",
    });
    expect(from).not.toHaveBeenCalled();
  });

  it("una administradora inactiva tampoco", async () => {
    m.obtenerUsuarioAdmin.mockResolvedValue({ nombre: "Jefa", rol: "administradora", activo: false });
    const { from } = sesion({ data: [{ id: ID }], error: null });
    expect(await darDeBajaSuscriptorAction(ID)).toMatchObject({ ok: false });
    expect(from).not.toHaveBeenCalled();
  });

  // B7 T0, 9: el mensaje exacto que ve la administradora, no solo que hay uno.
  it.each(["1 or 1=1", "", `${"0".repeat(8)}-0000-0000-0000-00000000000g`, 42 as unknown as string])(
    "un id que no es uuid (%j): «No encontramos a esa persona en la lista.» y no borra",
    async (id) => {
      const { from } = sesion({ data: [], error: null });
      const r = await darDeBajaSuscriptorAction(id);
      expect(r).toEqual({ ok: false, error: "No encontramos a esa persona en la lista." });
      expect(from).not.toHaveBeenCalled();
    },
  );

  it("si el borrado no afecta filas: «Esta persona ya no estaba en la lista.»", async () => {
    sesion({ data: [], error: null });
    expect(await darDeBajaSuscriptorAction(ID)).toEqual({
      ok: false,
      error: "Esta persona ya no estaba en la lista.",
    });
  });

  it("si la base falla, lo dice sin mostrar el error técnico", async () => {
    sesion({ data: null, error: { message: "permission denied for table suscriptores" } });
    const r = await darDeBajaSuscriptorAction(ID);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("permission denied");
  });

  it("borra por id con la sesión y devuelve {ok:true}", async () => {
    const { from, consulta, llamadas } = sesion({ data: [{ id: ID }], error: null });
    expect(await darDeBajaSuscriptorAction(ID)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith("suscriptores");
    expect(consulta.delete).toHaveBeenCalledTimes(1);
    expect(llamadas).toEqual([
      ["eq", "id", ID],
      ["select", "id"],
    ]);
  });
});

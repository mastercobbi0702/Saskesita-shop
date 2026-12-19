/**
 * B2 T10 (A/H14; T&C 3.8 y docs/legal §4.6) · `leerMiPedido` agrega la fecha de
 * publicación de la versión de los Términos que aceptó la compradora, para que
 * el ticket diga lo mismo que el correo. `mi_pedido` (SQL) no cambia: la fecha
 * sale de `obtenerTerminos` (en caché con la etiqueta «legales»).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  obtenerTerminos: vi.fn(),
  capturarError: vi.fn(),
}));

vi.mock("@/lib/acceso/cookie", () => ({ leerTokenPedido: async () => "token-de-prueba" }));
vi.mock("@/lib/auth/session", () => ({ obtenerUsuario: async () => null }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: m.capturarError }));
vi.mock("@/lib/supabase/admin", () => ({ crearClienteAdmin: () => ({ rpc: m.rpc }) }));
vi.mock("@/lib/datos/terminos", () => ({ obtenerTerminos: m.obtenerTerminos }));

import { leerMiPedido } from "@/lib/mi-pedido/leer";

const pedido = (terminos: { version: string | null; aceptados_en: string | null }) => ({
  numero: "SK-01023",
  estado: "pendiente_pago",
  terminos,
});

describe("leerMiPedido · fecha de publicación de los Términos", () => {
  beforeEach(() => {
    m.rpc.mockReset();
    m.obtenerTerminos.mockReset();
    m.capturarError.mockReset();
  });

  it("con versión aceptada agrega terminos.publicado_en de esa versión", async () => {
    m.rpc.mockResolvedValue({ data: pedido({ version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" }), error: null });
    m.obtenerTerminos.mockResolvedValue({
      version: "1.0", publicado_en: "2026-11-20T18:00:00Z", texto: "…", incluye_pena_l2: false,
    });

    const { mi } = await leerMiPedido("SK-01023");

    expect(m.obtenerTerminos).toHaveBeenCalledWith("1.0");
    expect(mi?.terminos).toEqual({
      version: "1.0", aceptados_en: "2026-11-28T18:00:00Z", publicado_en: "2026-11-20T18:00:00Z",
    });
  });

  it("si la versión no se encuentra, publicado_en queda en null", async () => {
    m.rpc.mockResolvedValue({ data: pedido({ version: "1.0", aceptados_en: "2026-11-28T18:00:00Z" }), error: null });
    m.obtenerTerminos.mockResolvedValue(null);

    const { mi } = await leerMiPedido("SK-01023");

    expect(mi?.terminos.publicado_en).toBeNull();
  });

  it("sin versión aceptada (pedido anterior) no consulta los Términos", async () => {
    m.rpc.mockResolvedValue({ data: pedido({ version: null, aceptados_en: null }), error: null });

    const { mi } = await leerMiPedido("SK-01023");

    expect(m.obtenerTerminos).not.toHaveBeenCalled();
    expect(mi?.terminos).toEqual({ version: null, aceptados_en: null });
  });

  it("si mi_pedido falla no consulta los Términos y devuelve null", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "falla" } });

    const { mi } = await leerMiPedido("SK-01023");

    expect(mi).toBeNull();
    expect(m.obtenerTerminos).not.toHaveBeenCalled();
  });
});

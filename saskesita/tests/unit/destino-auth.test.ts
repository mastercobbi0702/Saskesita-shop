/**
 * B1 T3 · A dónde va alguien al entrar (F2/9, F3/3, F1/6).
 *
 * El destino por rol lo decide la RPC `soy_personal()` (0045 §2), que no mira
 * el nivel aal: una integrante del personal con 2FA que entra en aal1 debe ir
 * a /panel (ahí el proxy le pide el código), no a /cuenta. Antes se leía
 * `usuarios_admin` con RLS `es_admin()`, que en aal1 con factor da falso.
 *
 * El cliente de Supabase es falso: solo `rpc`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { destinoTrasEntrar, resolverDestino } from "@/lib/auth/destino";
import type { Database } from "@/types/supabase";

type Respuesta = { data: unknown; error: { message: string } | null };

function clienteFalso(respuesta: Respuesta | Error) {
  const rpc = vi.fn(async () => {
    if (respuesta instanceof Error) throw respuesta;
    return respuesta;
  });
  return { sb: { rpc } as unknown as SupabaseClient<Database>, rpc };
}

const PERSONAL: Respuesta = { data: true, error: null };
const CLIENTA: Respuesta = { data: false, error: null };

describe("destinoTrasEntrar", () => {
  it("el personal activo va al panel", async () => {
    const { sb, rpc } = clienteFalso(PERSONAL);
    expect(await destinoTrasEntrar(sb)).toBe("/panel");
    expect(rpc).toHaveBeenCalledWith("soy_personal");
  });

  it("la clienta va a su cuenta", async () => {
    const { sb } = clienteFalso(CLIENTA);
    expect(await destinoTrasEntrar(sb)).toBe("/cuenta");
  });

  it("si la RPC responde con error (p. ej. aún no existe), va a su cuenta", async () => {
    const { sb } = clienteFalso({ data: null, error: { message: "Could not find the function" } });
    expect(await destinoTrasEntrar(sb)).toBe("/cuenta");
  });

  it("si la llamada truena (red), va a su cuenta", async () => {
    const { sb } = clienteFalso(new Error("fetch failed"));
    expect(await destinoTrasEntrar(sb)).toBe("/cuenta");
  });

  it("solo un `true` de verdad manda al panel", async () => {
    const { sb } = clienteFalso({ data: "true", error: null });
    expect(await destinoTrasEntrar(sb)).toBe("/cuenta");
  });
});

describe("resolverDestino", () => {
  it("la recuperación siempre va a /restablecer, aunque venga next", async () => {
    const { sb, rpc } = clienteFalso(PERSONAL);
    expect(await resolverDestino(sb, "recovery", "/cuenta/puntos")).toBe("/restablecer");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("respeta un next interno", async () => {
    const { sb, rpc } = clienteFalso(PERSONAL);
    expect(await resolverDestino(sb, null, "/cuenta/puntos")).toBe("/cuenta/puntos");
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each(["/\t/evil.com", "/\n/evil.com", "//evil.com", "https://evil.com"])(
    "un next que saldría de la tienda web (%j) cae al destino por rol",
    async (next) => {
      const { sb, rpc } = clienteFalso(PERSONAL);
      expect(await resolverDestino(sb, null, next)).toBe("/panel");
      expect(rpc).toHaveBeenCalledWith("soy_personal");
    },
  );

  it("sin next decide por rol", async () => {
    expect(await resolverDestino(clienteFalso(PERSONAL).sb, "signup", null)).toBe("/panel");
    expect(await resolverDestino(clienteFalso(CLIENTA).sb, "signup", null)).toBe("/cuenta");
    expect(await resolverDestino(clienteFalso(CLIENTA).sb, null, "")).toBe("/cuenta");
  });
});

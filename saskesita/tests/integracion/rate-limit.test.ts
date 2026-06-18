/**
 * Pruebas de INTEGRACIÓN del rate limiting de aplicación (SEC-6.7) contra la
 * Supabase LOCAL. Ejercitan la RPC `consumir_rate_limit` (migración 0020):
 * con un máximo de 2 por ventana, los dos primeros consumos están PERMITIDOS
 * (true) y el tercero se RECHAZA (false).
 */
import { describe, expect, it } from "vitest";
import { admin } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("Integración · rate limiting (SEC-6.7)", () => {
  it("permite hasta el máximo de la ventana y rechaza el siguiente", async () => {
    const sb = admin();
    // Clave única por corrida: aísla esta prueba de cualquier otra fila previa.
    const clave = `test:${Date.now()}`;

    // Con p_max = 2: consumo 1 → true, consumo 2 → true, consumo 3 → false.
    const r1 = await sb.rpc("consumir_rate_limit", {
      p_clave: clave,
      p_max: 2,
      p_ventana_seg: 60,
    });
    const r2 = await sb.rpc("consumir_rate_limit", {
      p_clave: clave,
      p_max: 2,
      p_ventana_seg: 60,
    });
    const r3 = await sb.rpc("consumir_rate_limit", {
      p_clave: clave,
      p_max: 2,
      p_ventana_seg: 60,
    });

    expect(r1.error).toBeNull();
    expect(r2.error).toBeNull();
    expect(r3.error).toBeNull();

    expect(r1.data).toBe(true);
    expect(r2.data).toBe(true);
    expect(r3.data).toBe(false);
  });
});

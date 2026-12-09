/**
 * 3i · `resolverRpc` con el error REAL de la BD: el tope de ampliación
 * (`TOPE_AMPLIACION`, D-A) trae las horas que quedan como JSON en `details`.
 * Una prueba unit con un `details` inventado dio falso verde una vez; esta usa
 * lo que PostgREST devuelve de verdad.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/server", () => ({ after: vi.fn() }));
vi.mock("@/lib/avisos/procesar", () => ({ procesarAvisos: vi.fn() }));
vi.mock("@/lib/observabilidad", () => ({ capturarError: vi.fn() }));

import { resolverRpc } from "@/lib/datos/resultado-panel";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { pedir } from "../helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

describe.skipIf(!HAY_DB)("3i · resolverRpc con el error real del tope de ampliación", () => {
  let aux: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    aux = await crearAdmin("auxiliar");
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("dice las horas que quedan y, al llegar al tope, que ya no se puede ampliar", async () => {
    const v = await crearVariante({ precio: 300, stock: 10 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const extender = (horas: number) =>
      aux.sb.rpc("extender_plazo_pago", {
        p_pago_id: p.pagoId,
        p_horas: horas,
        p_motivo: "Pidió más tiempo por WhatsApp",
      });

    expect(resolverRpc(await extender(100)).ok).toBe(true);

    const pasaria = resolverRpc(await extender(100));
    expect(pasaria).toMatchObject({ ok: false, codigo: "TOPE_AMPLIACION" });
    // «ampliar 68 h más», no solo «68 h»: el texto general trae «168 h» y daría falso verde.
    expect(pasaria.ok === false && pasaria.error).toContain("ampliar 68 h más");

    expect(resolverRpc(await extender(68)).ok).toBe(true);
    const tope = resolverRpc(await extender(1));
    expect(tope.ok === false && tope.error).toContain("ya llegó al tope");
  }, 120_000);
});

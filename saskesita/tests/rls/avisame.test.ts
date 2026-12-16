/**
 * Fase 4 · «Avísame»: nadie fuera del servidor lee ni escribe la tabla, ni
 * llama las RPC [S]; la demanda no es para la clienta.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { limpiarTodo } from "../helpers/siembra";

describe.skipIf(!credencialesPresentes())("RLS · avisame", () => {
  let clienta: UsuarioPrueba;
  beforeAll(async () => {
    clienta = await crearUsuario();
  });
  afterAll(async () => {
    await limpiarTodo();
  });

  for (const quien of ["anon", "authenticated"] as const) {
    it(`${quien} no lee ni escribe avisame`, async () => {
      const sb = quien === "anon" ? anonimo() : clienta.sb;
      expect((await sb.from("avisame").select("id").limit(1)).error).not.toBeNull();
      const alta = await sb.from("avisame").insert({
        tipo: "reposicion",
        variante_id: "00000000-0000-4000-8000-000000000000",
        email: `${MARCA}-rls@saskesita.test`,
      });
      expect(alta.error).not.toBeNull();
    });

    it(`${quien} no ejecuta las RPC de servidor`, async () => {
      const sb = quien === "anon" ? anonimo() : clienta.sb;
      const alta = await sb.rpc("suscribir_avisame", {
        p_tipo: "reposicion",
        p_objetivo: "00000000-0000-4000-8000-000000000000",
        p_email: `${MARCA}-rls@saskesita.test`,
      });
      expect(alta.error).not.toBeNull();
      expect((await sb.rpc("baja_avisame", { p_token: "00000000-0000-4000-8000-000000000000" })).error).not.toBeNull();
    });
  }

  it("anon no ejecuta demanda_avisame y la clienta recibe ROL_INSUFICIENTE", async () => {
    expect((await anonimo().rpc("demanda_avisame")).error).not.toBeNull();
    expect((await clienta.sb.rpc("demanda_avisame")).error?.message).toMatch(/ROL_INSUFICIENTE/);
  });
});

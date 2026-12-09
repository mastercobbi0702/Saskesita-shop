/**
 * 3h · La ficha y el checkout leen con el cliente ANÓNIMO las columnas nuevas
 * de la 0036 y las RPC públicas; las de servidor siguen cerradas.
 */
import { describe, expect, it } from "vitest";
import { anonimo } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";

describe.skipIf(!credencialesPresentes())("3h · RLS de lo que lee la tienda web", () => {
  it("anon lee productos.pais_origen y anticipo_minimo_monto", async () => {
    const { error } = await anonimo().from("productos").select("id, pais_origen, anticipo_minimo_monto").limit(1);
    expect(error).toBeNull();
  });

  it("anon lee variantes.detalles_empaque", async () => {
    const { error } = await anonimo().from("variantes").select("id, detalles_empaque").limit(1);
    expect(error).toBeNull();
  });

  it("anon ejecuta version_esquema y obtener_terminos", async () => {
    const v = await anonimo().rpc("version_esquema");
    expect(v.error).toBeNull();
    expect(v.data).toBe(36);
    const t = await anonimo().rpc("obtener_terminos", {});
    expect(t.error).toBeNull();
  });

  it("anon NO ejecuta abrir_acceso ni mi_pedido", async () => {
    expect((await anonimo().rpc("abrir_acceso", { p_token: "skp_x" })).error).not.toBeNull();
    expect(
      (await anonimo().rpc("mi_pedido", { p_numero: "SK-00001", p_token: "skp_x", p_auth_uid: null as unknown as string })).error,
    ).not.toBeNull();
  });
});

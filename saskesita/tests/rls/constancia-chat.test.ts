/**
 * Parte 6 (0054) · Quién ejecuta lo nuevo (diseño 17.5, G5): mensajes_para_constancia_panel la ejecuta el panel
 * (authenticated, con el rol revisado adentro); las dos internas, nadie: ni el servidor (service_role).
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const PEDIDO = "00000000-0000-4000-8000-000000000054";

describe.skipIf(!credencialesPresentes())("RLS · lo nuevo de la 0054", () => {
  let clienta: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;

  beforeAll(async () => {
    clienta = await crearUsuario();
    almacen = await crearAdmin("almacen");
    auxiliar = await crearAdmin("auxiliar");
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it.each([
    ["public.mensajes_para_constancia_panel(uuid,integer)", { anon: false, auth: true, servicio: false }],
    ["public._mensajes_constancia(uuid)", { anon: false, auth: false, servicio: false }],
    ["public._constancia_chat(uuid,text)", { anon: false, auth: false, servicio: false }],
  ])("%s: los permisos de 5.6", async (firma, esperado) => {
    const [f] = await consultaPg<{ anon: boolean; auth: boolean; servicio: boolean }>(
      `select has_function_privilege('anon', $1::regprocedure, 'execute') as anon,
              has_function_privilege('authenticated', $1::regprocedure, 'execute') as auth,
              has_function_privilege('service_role', $1::regprocedure, 'execute') as servicio`,
      [firma],
    );
    expect(f).toEqual(esperado);
  });

  it("la auxiliar la lee (sin mensajes, []); almacén y la clienta: ROL_INSUFICIENTE; sin sesión no se ejecuta", async () => {
    const r = await auxiliar.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: PEDIDO });
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
    for (const quien of [almacen, clienta]) {
      const n = await quien.sb.rpc("mensajes_para_constancia_panel", { p_pedido_id: PEDIDO });
      expect(n.error?.message).toContain("ROL_INSUFICIENTE");
    }
    const a = await anonimo().rpc("mensajes_para_constancia_panel", { p_pedido_id: PEDIDO });
    expect(a.error).not.toBeNull();
    expect(a.data).toBeNull();
  });

  it("las internas no se llaman desde la API, ni con sesión", async () => {
    const c = await clienta.sb.rpc("_constancia_chat", { p_pedido_id: PEDIDO, p_origen: "chat:1" });
    expect(c.error).not.toBeNull();
    const m = await auxiliar.sb.rpc("_mensajes_constancia", { p_pedido_id: PEDIDO });
    expect(m.error).not.toBeNull();
  });
});

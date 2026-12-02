/**
 * 3d · Permisos de §D: las de panel para authenticated (con su rol adentro),
 * la de servidor solo para service_role, las internas para nadie, y todas
 * security definer con search_path vacío.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { sql } from "../helpers/pedido-y-pago";
import { codigoDe, permisos } from "../helpers/preventas";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const UUID = "00000000-0000-0000-0000-000000000000";

const PANEL = [
  "public.registrar_llegada(uuid, uuid[])",
  "public.marcar_preventa_lista(uuid)",
  "public.iniciar_plazo_liquidacion(uuid)",
  "public.cancelar_preventa_renglones(uuid, uuid[], text, text)",
  "public.confirmar_ofertas_retraso(uuid[])",
  "public.descartar_oferta_retraso(uuid, text, text)",
  "public.enviar_existencia_mixto(uuid, text, timestamp with time zone, text)",
  "public.enviar_lo_de_existencia(uuid, public.paqueteria, text)",
  "public.crear_pago_saldo_preventa(uuid)",
];
// Desde la 0037 el panel llega a validar_pago_saldo por aprobar_revision: authenticated ya no la ejecuta.
const REVOCADA_0037 = "public.validar_pago_saldo(uuid, boolean)";
const SERVIDOR = ["public.pedir_envio_existencia(text, text, uuid)"];
const INTERNAS = [
  "public._aprobar_saldo_preventa(uuid)",
  "public._soltar_apartados(uuid[])",
  "public._ofertas_retraso_sin_efecto(uuid[], text)",
  "public._cerrar_envio_extra(uuid)",
  "public._paso_lista(uuid)",
  "public._registrar_llegada(uuid, uuid[])",
  "public._pena_preventa(uuid, uuid)",
  "public._vencer_preventa(uuid, uuid)",
  "public._revertir_pena_preventa(uuid, date)",
  "public._cancelar_renglones_preventa(uuid, uuid[], text, text)",
  "public._crear_cargo_envio_extra(uuid)",
  "public._envio_extra_aprobado()",
  "public._pedidos_existencia_lista()",
  "public._mi_pedido_mixto(uuid)",
];
const PROCESOS = ["public.vencer_anticipos_preventa()", "public.detectar_preventas_retrasadas()"];

describe.skipIf(!HAY_DB)("RLS · permisos de 3d (0036 §D)", () => {
  let almacen: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    almacen = await crearAdmin("almacen");
    auxiliar = await crearAdmin("auxiliar");
    clienta = await crearUsuario();
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("las de panel: authenticated sí (el rol se revisa adentro), anon no", async () => {
    for (const f of PANEL) expect(await permisos(f), f).toMatchObject({ anon: false, authenticated: true });
  });

  it("validar_pago_saldo (0037): authenticated ya no; service_role sí", async () => {
    expect(await permisos(REVOCADA_0037)).toEqual({ anon: false, authenticated: false, service_role: true });
  });

  it("la de servidor: solo service_role", async () => {
    for (const f of SERVIDOR) {
      expect(await permisos(f), f).toEqual({ anon: false, authenticated: false, service_role: true });
    }
  });

  it("las internas: nadie", async () => {
    for (const f of INTERNAS) {
      expect(await permisos(f), f).toEqual({ anon: false, authenticated: false, service_role: false });
    }
  });

  it("los procesos: ni anon ni authenticated; vencer conserva service_role (ruta de Vercel)", async () => {
    for (const f of PROCESOS) expect(await permisos(f), f).toMatchObject({ anon: false, authenticated: false });
    expect((await permisos(PROCESOS[0])).service_role).toBe(true);
  });

  it("todas son security definer con search_path vacío", async () => {
    const malas = await sql<{ f: string }>(
      `select p.oid::regprocedure::text as f
         from pg_proc p
        where p.oid = any ($1::regprocedure[])
          and (not p.prosecdef or not coalesce('search_path=""' = any (p.proconfig), false))`,
      [[...PANEL, REVOCADA_0037, ...SERVIDOR, ...INTERNAS, ...PROCESOS]],
    );
    expect(malas).toEqual([]);
  });

  it("roles de punta a punta: almacén, auxiliar, clienta y anon", async () => {
    expect(codigoDe(await almacen.sb.rpc("registrar_llegada", { p_pedido_id: UUID, p_item_ids: null }))).toBe(
      "ROL_INSUFICIENTE",
    );
    expect(
      codigoDe(
        await auxiliar.sb.rpc("cancelar_preventa_renglones", {
          p_pedido_id: UUID,
          p_item_ids: [UUID],
          p_causa: "proveedor",
          p_motivo: "Prueba de permisos",
        }),
      ),
    ).toBe("ROL_INSUFICIENTE");
    expect(codigoDe(await clienta.sb.rpc("iniciar_plazo_liquidacion", { p_pago_id: UUID }))).toBe("ROL_INSUFICIENTE");
    const r = await anonimo().rpc("pedir_envio_existencia", { p_numero: "SK-00001", p_token: "x", p_auth_uid: null });
    expect(r.error, "anon no ejecuta funciones de servidor").not.toBeNull();
  });
});

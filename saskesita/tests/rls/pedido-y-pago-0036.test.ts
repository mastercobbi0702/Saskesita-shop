/**
 * 3b · Permisos de las funciones de pedido y pago (spec pedido confiable §3.1
 * «Permisos» y §12 «RLS»; mapa de la fase 3 §3).
 *
 *   [P] panel   — authenticated las ejecuta y adentro exige es_personal;
 *   [C] interna — ni anon ni authenticated (service_role conserva liberar);
 *   crear_pedido — anon, authenticated y service_role hasta la activación (3k).
 * Todas son SECURITY DEFINER con search_path vacío, salvo crear_pedido (§3.1).
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { anonimo, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { CAUSA_PRUEBA } from "../helpers/compensaciones";
import { sql } from "../helpers/pedido-y-pago";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const CERO = "00000000-0000-0000-0000-000000000000";
const MOTIVO = "Prueba de permisos";

/** [P] con los argumentos mínimos para pasar la validación de rol. */
const PANEL: [string, string, Record<string, unknown>][] = [
  ["aprobar_revision(uuid,uuid[],numeric,text,text,date)", "aprobar_revision",
    { p_pago_id: CERO, p_comprobante_ids: [], p_monto_recibido: 1, p_referencia: null }],
  ["rechazar_revision(uuid,uuid[],text,text,numeric)", "rechazar_revision",
    { p_pago_id: CERO, p_comprobante_ids: [], p_motivo: MOTIVO }],
  ["cerrar_revision_sin_aviso(uuid,text,text)", "cerrar_revision_sin_aviso",
    { p_pago_id: CERO, p_motivo: "duplicado", p_nota: MOTIVO }],
  ["adjuntar_comprobante_panel(uuid,text,text,text,date)", "adjuntar_comprobante_panel",
    { p_pago_id: CERO, p_ruta: null, p_nota: MOTIVO, p_sha256: null, p_fecha_transferencia: null }],
  ["extender_plazo_pago(uuid,integer,text)", "extender_plazo_pago",
    { p_pago_id: CERO, p_horas: 1, p_motivo: MOTIVO }],
  ["extender_plazos_masivo(integer,text)", "extender_plazos_masivo", { p_horas: 1, p_motivo: MOTIVO }],
  ["registrar_pago_contra_entrega(uuid)", "registrar_pago_contra_entrega", { p_pedido_id: CERO }],
  ["entregar_contra_entrega(uuid)", "entregar_contra_entrega", { p_pedido_id: CERO }],
  // B4 T3 (0048): gana p_nota_interna y p_motivo es una causa cerrada.
  ["cancelar_pedido_panel(uuid,text,text,jsonb,text)", "cancelar_pedido_panel",
    { p_pedido_id: CERO, p_motivo: CAUSA_PRUEBA, p_nota_interna: MOTIVO }],
  // B3 T3 (0047): la marca «Me escribió a tiempo» (D3).
  ["registrar_clienta_escribio(uuid,timestamptz,text)", "registrar_clienta_escribio",
    { p_pago_id: CERO, p_escribio_en: "2026-01-01T00:00:00Z", p_nota: MOTIVO }],
  // B4 T4 (0048 §4.3): recibir una devolución con descuento por daño (C/H3).
  ["recibir_devolucion_con_descuento(uuid,numeric,text,text[],text,text,boolean)", "recibir_devolucion_con_descuento",
    { p_devolucion_id: CERO, p_descuento: 10, p_motivo: MOTIVO, p_fotos: [], p_nota: MOTIVO }],
  // B4 T8 (0048 §5.3): la bonificación aparte, fuera de la bolsa (C/H5).
  ["registrar_bonificacion_pedido(uuid,text,numeric,timestamptz,text,uuid[])", "registrar_bonificacion_pedido",
    { p_pedido_id: CERO, p_supuesto: "entrega_tardia", p_monto: 10, p_reclamado_en: "2026-01-01T00:00:00Z",
      p_nota: MOTIVO }],
  // B4-bis T18 (0048 §13): reponer la pieza de una reclamación (T&C 7.3).
  ["reponer_pieza(uuid,jsonb,text,text)", "reponer_pieza",
    { p_devolucion_id: CERO, p_piezas: [{ item_id: CERO, cantidad: 1 }], p_guia: null, p_paqueteria: null }],
  // B5 T7 (0049 §PV-06): «Dar plazo nuevo y avisarle» (T&C 6.9), solo la administradora.
  ["dar_plazo_nuevo_preventa(uuid,text,text)", "dar_plazo_nuevo_preventa",
    { p_pedido_id: CERO, p_causa: "falla_nuestra", p_nota: MOTIVO }],
  // B5 T1 (0049 §H01): la oferta por retraso solo termina con «ya llegó».
  ["descartar_oferta_retraso(uuid,text,text)", "descartar_oferta_retraso",
    { p_id: CERO, p_motivo: "ya_llego", p_nota: MOTIVO }],
  // B5-bis T14 (0049 §T14; T&C 8.1–8.3 y 7.4): «Cancelar solo la preventa (la clienta lo pidió)».
  ["cancelar_solo_preventa_panel(uuid,text,timestamptz,boolean,text,numeric,text,date)", "cancelar_solo_preventa_panel",
    { p_pedido_id: CERO, p_origen: "whatsapp", p_avisado_en: "2026-01-01T00:00:00Z", p_telefono_coincide: true,
      p_nota: MOTIVO }],
];
const INTERNAS = [
  "liberar_reservas_vencidas()",
  "_caida_total(uuid,text,text)",
  "_bolsa_caida(uuid)",
  "_ofertas_retraso_sin_efecto(uuid[],text)",
  "_revertir_pena_preventa(uuid,date)",
  "puntos_segun_estado_pedido()",
  // B3 T1 (0047): ¿la clienta ya no puede subir comprobante a ese pago?
  "_pago_sin_subida(uuid)",
  // B7-ter T1 (0047 §9): la regla aplicada de la preventa vencida, sin depender del aviso que se purga.
  "_regla_vencida_aplicada(uuid)",
  // Revisión de B7-ter T1 (0047 §9): la preventa caída (por el saldo) y la fecha límite del saldo vencido.
  "_preventa_caida(uuid)",
  "_limite_saldo_vencido(uuid)",
  // B4 T4 (0048 §4.1): el cuerpo común de recibir una devolución, con o sin descuento.
  "_recibir_devolucion(uuid,text,text,numeric,text,text[],boolean)",
  // B4 T14 (0048 §10): lo recibido en un pago incompleto (fijado al rechazar) y su compensación.
  "_comprobantes_recibido()",
  "_recibido_de_pago(uuid)",
  "_recibido_sin_registrar(uuid)",
  "_compensar_recibido(uuid,uuid,text,boolean)",
  // B4-bis T15 (0048 §10): lo que llega ya cancelado, lo que llegó de un pago que se cierra sin
  // aprobar (el envío aparte, sobre todo) y si un tardío todavía reactiva el pedido.
  "_comprobantes_recibido_cancelado()",
  "_pagos_cerrado_recibido()",
  "_pedido_reactivable(uuid,uuid)",
  // B4-bis T16 (0048 §11): la 0048 la redefine desde la 0046; sigue sin que nadie de fuera la ejecute.
  "_aplicar_eleccion(uuid,text,text,text,text,text,timestamptz)",
  // B4-bis T17 (0048 §12): la 0048 la redefine desde la 0036 (gana `credito`); solo la llama mi_pedido.
  "_mi_pedido_compensaciones(uuid,boolean)",
  "_vencer_preventa(uuid,uuid)",
  "_pagos_guarda()",
  // B5 T12 (0049 §T12): la 0049 las redefine desde la 0048; siguen sin que nadie de fuera las ejecute.
  "_cancelar_renglones_preventa(uuid,uuid[],text,text)",
  "_render_aviso_pedido(public.avisos)",
  // B5-bis T14 (0049 §T14): la 0049 las redefine (de la 0036 y la 0048); solo las llaman
  // cancelar_por_clienta, cancelar_por_clienta_panel, cancelar_solo_preventa_panel y mi_pedido.
  "_cancelacion_clienta(uuid,timestamptz,uuid[],jsonb)",
  "_mi_pedido_cancelacion(uuid)",
  // B6 T10 (0049; punto 4): la 0049 la redefine desde la 0039 (candado por suscripción); solo la llaman
  // los disparos de «Avísame» y el barrido del cron de avisos.
  "_avisame_encolar(uuid)",
];

async function permisos(firma: string) {
  const [r] = await sql<{ anon: boolean; auth: boolean; servicio: boolean; definer: boolean; config: string[] | null }>(
    `select has_function_privilege('anon', p.oid, 'execute') as anon,
            has_function_privilege('authenticated', p.oid, 'execute') as auth,
            has_function_privilege('service_role', p.oid, 'execute') as servicio,
            p.prosecdef as definer, p.proconfig as config
       from pg_proc p where p.oid = to_regprocedure($1)`,
    [`public.${firma}`],
  );
  if (!r) throw new Error(`no existe public.${firma}`);
  return r;
}

describe.skipIf(!HAY_DB)("3b · permisos de pedido y pago (0036)", () => {
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it("las RPC de panel: authenticated sí, anon no; SECURITY DEFINER con search_path vacío", async () => {
    for (const [firma] of PANEL) {
      expect(await permisos(firma), firma).toMatchObject({
        anon: false,
        auth: true,
        definer: true,
        config: ['search_path=""'],
      });
    }
  });

  it("las internas no las ejecuta ni anon ni authenticated; liberar sigue para service_role", async () => {
    for (const firma of INTERNAS) {
      expect(await permisos(firma), firma).toMatchObject({
        anon: false,
        auth: false,
        definer: true,
        config: ['search_path=""'],
      });
    }
    expect((await permisos("liberar_reservas_vencidas()")).servicio).toBe(true);
    for (const firma of INTERNAS.filter((f) => f !== "liberar_reservas_vencidas()")) {
      expect((await permisos(firma)).servicio, firma).toBe(false);
    }
  });

  it("D11 y D12: confirmar_pago_externo solo service_role (search_path = public); reembolso_por es invoker para el panel", async () => {
    expect(await permisos("confirmar_pago_externo(text,text)")).toMatchObject({
      anon: false,
      auth: false,
      servicio: true,
      definer: true,
      config: ["search_path=public"],
    });
    expect(await permisos("reembolso_por(public.pedidos)")).toMatchObject({
      anon: false,
      auth: true,
      servicio: true,
      definer: false,
      config: ['search_path=""'],
    });
  });

  it("crear_pedido sigue abierta en la ventana de compatibilidad y conserva search_path = public", async () => {
    expect(await permisos("crear_pedido(jsonb)")).toMatchObject({
      anon: true,
      auth: true,
      servicio: true,
      definer: true,
      config: ["search_path=public"],
    });
  });

  it("una clienta con sesión recibe ROL_INSUFICIENTE en cada RPC de panel; anon ni las invoca", async () => {
    for (const [, nombre, args] of PANEL) {
      const r = await clienta.sb.rpc(nombre, args);
      expect(r.error?.message ?? "", nombre).toContain("ROL_INSUFICIENTE");
      const a = await anonimo().rpc(nombre, args);
      expect(a.error, `anon ${nombre}`).not.toBeNull();
    }
  });
});

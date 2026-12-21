/**
 * Fase 3c · «Mi pedido» (0036 §C, mapa §3.8, spec §1.6 y §3.4).
 *
 * mi_pedido da acceso con un token vigente del mismo número o con la sesión de
 * la dueña; si no, null. Por enlace no lleva la calle; los datos bancarios solo
 * salen si se puede subir; ningún campo trae el id del pago; el id de un
 * comprobante solo sale si es propio. Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MiPedido } from "@/lib/mi-pedido/tipos";
import { admin, anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import {
  borrarSubidasDePrueba,
  consultaPg,
  pedidoConToken,
  rpcServidor,
  subirComprobanteDePrueba,
  tokenDe,
  type PedidoConToken,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();

const CLAVES = [
  "cancelacion", "cancelar", "compensaciones", "contacto", "creado_en",
  "datos_bancarios", "envio", "estado", "linea", "metodo_pago", "mixto_atrasado",
  "numero", "pago", "paso", "por_sesion", "preventa_vencida", "regla_no_liquidada", "renglones", "terminos", "tipo",
  "totales",
];
const CLAVES_PAGO = [
  "concepto", "intentos_restantes", "monto", "motivo_no_subir", "puede_reemplazar",
  "puede_subir", "ronda", "rondas_previas", "tipo", "vence_en",
];

const miPedido = (numero: string, token: string | null, uid: string | null = null) =>
  rpcServidor<MiPedido | null>("mi_pedido", { p_numero: numero, p_token: token, p_auth_uid: uid });

async function subir(p: PedidoConToken, token = p.token) {
  const s = await subirComprobanteDePrueba({ pedidoId: p.id, pagoId: p.pagoId });
  const r = await rpcServidor<{ ok: boolean; comprobante_id: string }>("registrar_comprobante", {
    p_numero: p.numero, p_token: token, p_auth_uid: null,
    p_ruta: s.ruta, p_sha256: s.sha256, p_modo: "agregar", p_reemplaza_id: null,
  });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return r.comprobante_id;
}

async function montoDe(pagoId: string) {
  const { data } = await DB.from("pagos").select("monto").eq("id", pagoId).single();
  return Number(data!.monto);
}

let nRef = 0;

describe.skipIf(!HAY_DB)("«Mi pedido» (0036 §C)", () => {
  let jefa: UsuarioPrueba;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
  }, 120_000);

  afterAll(async () => {
    await borrarSubidasDePrueba();
    await limpiarTodo();
  }, 120_000);

  async function aprobar(p: PedidoConToken, comprobanteId: string) {
    const r = await jefa.sb.rpc("aprobar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: [comprobanteId],
      p_monto_recibido: await montoDe(p.pagoId),
      p_referencia: `${MARCA}-ref-${nRef++}`,
    });
    expect(r.error, r.error?.message).toBeNull();
    expect((r.data as { ok?: boolean } | null)?.ok).not.toBe(false);
  }

  it("sin acceso devuelve null: sin token, con un token de otro pedido o con otra sesión", async () => {
    const p = await pedidoConToken();
    const otro = await pedidoConToken();
    const u = await crearUsuario();
    expect(await miPedido(p.numero, null)).toBeNull();
    expect(await miPedido(p.numero, otro.token)).toBeNull();
    expect(await miPedido(p.numero, null, u.userId)).toBeNull();
    const anon = await anonimo().rpc("mi_pedido", { p_numero: p.numero, p_token: p.token, p_auth_uid: null });
    expect(anon.error?.message ?? "").toMatch(/permission denied/i);
  }, 60_000);

  it("por enlace: la forma exacta de §3.8, sin calle, con datos bancarios y sin el id del pago", async () => {
    const p = await pedidoConToken();
    const m = (await miPedido(p.numero, p.token))!;
    expect(Object.keys(m).sort()).toEqual(CLAVES);
    expect(Object.keys(m.pago!).sort()).toEqual(CLAVES_PAGO);
    expect(m).toMatchObject({
      numero: p.numero,
      estado: "pendiente_pago",
      paso: "esperando_pago",
      tipo: "contado",
      metodo_pago: "transferencia_manual",
      por_sesion: false,
      compensaciones: [],
      cancelar: { puede_cancelar: true, solo_preventa: false, cancelar_hasta: null, devolucion: null },
      mixto_atrasado: null,
      cancelacion: null,
      preventa_vencida: null,
    });
    expect(m.envio.calle).toBeNull();
    expect(m.envio).toMatchObject({ ciudad: "Acapulco", cp: "39300", paqueteria: "estafeta" });
    expect(m.pago).toMatchObject({
      concepto: "completo",
      tipo: "transferencia_manual",
      puede_subir: true,
      motivo_no_subir: null,
      puede_reemplazar: false,
      intentos_restantes: 3,
      ronda: [],
      rondas_previas: [],
    });
    expect(m.datos_bancarios).toEqual(
      expect.objectContaining({ banco: expect.any(String), clabe: expect.any(String), titular: expect.any(String) }),
    );
    expect(m.totales).toMatchObject({ pagado: 0, por_pagar_ahora: m.pago!.monto });
    expect(m.renglones).toHaveLength(1);
    expect(m.linea[0]).toMatchObject({ paso: "creado" });
    expect(m.contacto.correo_enmascarado).toMatch(/^.{1,2}\*\*\*@saskesita\.test$/);
    // Sin versión de términos con pena L2: la regla del legado (saldo a favor por omisión).
    expect(m.regla_no_liquidada).toBe("saldo_a_favor");
    expect(JSON.stringify(m), "ningún campo trae el id del pago").not.toContain(p.pagoId);
  }, 60_000);

  it("con la sesión de la dueña lleva la calle y por_sesion", async () => {
    const u = await crearUsuario();
    const p = await pedidoConToken({ sb: u.sb });
    const m = (await miPedido(p.numero, null, u.userId))!;
    expect(m.por_sesion).toBe(true);
    expect(m.envio.calle).toBe("Calle de Prueba 1");
  }, 60_000);

  it("con un comprobante: comprobante_recibido; el id solo lo ve quien lo subió", async () => {
    const p = await pedidoConToken();
    const cid = await subir(p);
    const propio = (await miPedido(p.numero, p.token))!;
    expect(propio.paso).toBe("comprobante_recibido");
    expect(propio.pago!.ronda).toEqual([
      expect.objectContaining({ id: cid, estado: "en_revision", propio: true }),
    ]);
    expect(propio.pago!.puede_reemplazar).toBe(true);
    expect(propio.pago!.puede_subir, "aún caben 2 en la ronda").toBe(true);

    const ajeno = (await miPedido(p.numero, await tokenDe(p.id)))!;
    expect(ajeno.pago!.ronda).toEqual([
      expect.objectContaining({ id: null, propio: false }),
    ]);
    expect(ajeno.pago!.puede_reemplazar).toBe(false);
  }, 60_000);

  it("aprobado: pago_verificado, sin pago vigente, sin datos bancarios y con lo pagado", async () => {
    const p = await pedidoConToken();
    await aprobar(p, await subir(p));
    const m = (await miPedido(p.numero, p.token))!;
    expect(m.paso).toBe("pago_verificado");
    expect(m.pago).toBeNull();
    expect(m.datos_bancarios).toBeNull();
    expect(m.totales.pagado).toBe(m.totales.total - m.totales.saldo_aplicado);
    expect(m.totales.por_pagar_ahora).toBe(0);
    expect(m.linea.map((e) => e.paso)).toEqual(expect.arrayContaining(["creado", "por_validar", "pagado"]));
  }, 60_000);

  it("rechazado: vuelve a esperando_pago con la ronda previa y un intento menos", async () => {
    const p = await pedidoConToken();
    const cid = await subir(p);
    const r = await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: [cid],
      p_motivo: "La imagen no se lee bien",
    });
    expect(r.error, r.error?.message).toBeNull();
    const m = (await miPedido(p.numero, p.token))!;
    expect(m.paso).toBe("esperando_pago");
    expect(m.pago!.intentos_restantes).toBe(2);
    expect(m.pago!.ronda).toEqual([]);
    expect(m.pago!.rondas_previas).toEqual([
      expect.objectContaining({ ronda: 1, estado: "rechazado", motivo_rechazo: "La imagen no se lee bien" }),
    ]);
  }, 60_000);

  it("contra entrega: pagas_al_recibir, no se sube comprobante y no hay datos bancarios", async () => {
    const p = await pedidoConToken({ metodo: "contra_entrega" });
    const m = (await miPedido(p.numero, p.token))!;
    expect(m).toMatchObject({ paso: "pagas_al_recibir", tipo: "contra_entrega", datos_bancarios: null });
    expect(m.pago).toMatchObject({
      tipo: "contra_entrega",
      puede_subir: false,
      motivo_no_subir: "PAGO_NO_ACEPTA_COMPROBANTE",
    });
  }, 60_000);

  it("cancelado por plazo: cancelado con origen, tardío hasta 7 días y se puede subir", async () => {
    const p = await pedidoConToken();
    await DB.from("pagos")
      .update({ vence_en: new Date(Date.now() - 60_000).toISOString() })
      .eq("id", p.pagoId);
    await consultaPg("select public.liberar_reservas_vencidas()");
    const m = (await miPedido(p.numero, p.token))!;
    expect(m.paso).toBe("cancelado");
    expect(m.cancelacion).toMatchObject({ origen: "plazo" });
    const dias =
      (Date.parse(m.cancelacion!.tardio_hasta!) - Date.parse(m.cancelacion!.cancelado_en!)) / 86_400_000;
    expect(dias).toBeCloseTo(7, 5);
    expect(m.pago!.puede_subir).toBe(true);
    expect(m.datos_bancarios).not.toBeNull();
  }, 60_000);

  it("preventa y mixto: el tipo; al aprobar el anticipo, apartado", async () => {
    const preventa = await pedidoConToken({ tipo: "preventa" });
    expect((await miPedido(preventa.numero, preventa.token))!).toMatchObject({ tipo: "preventa" });
    const mixto = await pedidoConToken({ tipo: "mixto" });
    const mm = (await miPedido(mixto.numero, mixto.token))!;
    expect(mm.tipo).toBe("mixto");
    expect(mm.pago!.concepto).toBe("anticipo");

    await aprobar(preventa, await subir(preventa));
    const m = (await miPedido(preventa.numero, preventa.token))!;
    expect(m).toMatchObject({ estado: "preventa_anticipo", paso: "apartado" });
    expect(m.renglones[0]).toMatchObject({ es_preventa: true });
    expect(m.renglones[0].llegada_prometida).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  }, 120_000);
});

/**
 * B4 T14 (tarea nueva del maestro; T&C 8.3, 4.7 y 9.2) · Lo recibido en un pago
 * incompleto se devuelve al cancelar (0048 §10).
 *
 * Cuando el panel rechaza una ronda por «monto incompleto», el pago sigue sin
 * aprobar y lo que la clienta ya transfirió solo queda como `faltante` en los
 * comprobantes. `_recibido_sin_registrar` lo suma con la regla única de B3-bis
 * T23 (por pago sin aprobar: monto − faltante de la ronda rechazada más reciente
 * que lo tenga) y `_bolsa` lo cuenta en R, así que toda cancelación lo devuelve:
 *   1. el helper y la bolsa (sin doble cuenta al aprobar el resto);
 *   2. la clienta cancela desde «Mi pedido»;
 *   3. la tienda cancela desde el panel (causas de T3);
 *   4. vence el plazo (liberar_reservas_vencidas, con la espera de 72 h sin
 *      intentos de la 0047): nace la compensación «pago_incompleto» y el aviso
 *      cancelado_plazo la lleva. Si se reactiva (T&C 4.7) la compensación sin
 *      pagar se anula; si ya se le pagó, se reactiva solo si lo recibido en total
 *      menos lo devuelto cubre el pago (RECIBIDO_YA_DEVUELTO si no);
 *   5. el proveedor cancela la preventa con el anticipo incompleto;
 *   6. el tope (_compensaciones_tope) cuenta lo recibido;
 *   7. regresiones: resto aprobado y luego cancelado; saldo de preventa
 *      incompleto al vencer (lo que llegó del saldo se le devuelve aparte de la pena);
 *   8. lo recibido se guarda al rechazar (comprobantes.recibido): una revocación
 *      parcial que baja el saldo no lo cambia (corrección de la revisión: antes
 *      salía negativo y la bolsa le quitaba dinero); si ya cubre el saldo nuevo,
 *      el saldo se liquida con eso y lo de más es un excedente;
 *   9. si al revocar ya no queda preventa (solo lo de existencia), el saldo se
 *      cierra y lo que llegó de él se le ofrece.
 *
 * El estado se arma con las RPC reales (rechazar_revision con monto_incompleto).
 * Todo lleva la MARCA de la corrida y lo borra limpiarTodo(). Se SALTA sin
 * Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import {
  CAUSA_PRUEBA,
  codigoCancelacion,
  compensacionesDe,
  darSaldo,
  datos,
  hoyCentro,
  i7Rotos,
  pagar,
  pedidoDe,
  pedir,
  pedirDeHaceUnMes,
  sql,
  type Comp,
} from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import {
  avisosDe,
  bolsaCuadra,
  conComprobante,
  enTransaccion,
  errorSql,
  vencerPago,
} from "../helpers/pedido-confiable";
import { rondaDe } from "../helpers/pedido-y-pago";
import {
  atrasar,
  confirmado,
  entregarAvisosSaldo,
  fechaCentro,
  fijarRegla,
  pagoSaldo,
  preventaVerificada,
  terminosConL2,
  vencerSaldo,
  vencerUno,
} from "../helpers/preventas";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const FALTA = 200;
/** CLABE de prueba con dígito verificador correcto (la de cancelar-panel.test.ts). */
const CLABE = "002180001234567896";

const vivas = (cs: Comp[]) => cs.filter((c) => !["cancelada", "sin_efecto", "propuesta"].includes(c.estado));

describe.skipIf(!HAY_DB)("B4 T14 · lo recibido en un pago incompleto se devuelve al cancelar (0048 §10)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let l2: string;

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    l2 = await terminosConL2(true);
  }, 120_000);
  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  const montoDe = async (pagoId: string) =>
    Number((await sql<{ monto: string }>("select monto from public.pagos where id = $1", [pagoId]))[0].monto);
  const recibidoSinRegistrar = async (pedidoId: string) =>
    Number(
      (await sql<{ v: string }>("select public._recibido_sin_registrar($1) as v", [pedidoId]))[0].v,
    );

  /** Abre una ronda (comprobante de panel) y la rechaza como la auxiliar. */
  async function rechazar(pagoId: string, tipo: "otro" | "monto_incompleto", falta = FALTA) {
    await conComprobante(pagoId);
    const r = await aux.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: tipo === "monto_incompleto" ? "Llegó solo una parte del monto" : "La imagen no se lee.",
      p_tipo: tipo,
      p_faltante: tipo === "monto_incompleto" ? falta : null,
    });
    expect(r.error, r.error?.message).toBeNull();
  }

  /** Abre una ronda con el resto y la aprueba (`modo`), con el total recibido. */
  function aprobarResto(
    quien: UsuarioPrueba,
    pagoId: string,
    monto: number,
    modo: "surtir" | "registrar_y_compensar" = "surtir",
    fecha: string | null = null,
  ) {
    return conComprobante(pagoId).then(async () =>
      quien.sb.rpc("aprobar_revision", {
        p_pago_id: pagoId,
        p_comprobante_ids: await rondaDe(pagoId),
        p_monto_recibido: monto,
        p_referencia: null,
        p_modo: modo,
        p_fecha_transferencia: fecha,
      }),
    );
  }

  /** Pedido de contado por transferencia con una ronda rechazada por «faltan $200». */
  async function conIncompleto(precio = 500, clienta?: UsuarioPrueba) {
    const p = await pedir([{ precio }], clienta ? { clienta } : {});
    const monto = await montoDe(p.pagoId);
    await rechazar(p.pagoId, "monto_incompleto");
    return { p, monto, recibido: monto - FALTA };
  }

  /** Lo que guardó el rechazo de «monto incompleto» del pago (comprobantes.recibido). */
  async function conIncompletoMontos(pagoId: string, monto: number) {
    const [f] = await sql<{ recibido: string | null; faltante: string | null }>(
      `select recibido, faltante from public.comprobantes
        where pago_id = $1 and estado_revision = 'rechazado' and faltante > 0
        order by ronda desc, id desc limit 1`,
      [pagoId],
    );
    return { recibido: Number(f?.recibido ?? Number.NaN), faltante: Number(f?.faltante ?? Number.NaN), monto };
  }

  /** Corre liberar_reservas_vencidas hasta que el pedido quede cancelado (otras suites también la corren). */
  async function vencerHastaCancelar(pedidoId: string) {
    for (let i = 0; i < 15; i++) {
      const r = await DB.rpc("liberar_reservas_vencidas");
      expect(r.error, r.error?.message).toBeNull();
      if ((await pedidoDe(pedidoId)).estado === "cancelado") return;
      await new Promise((ok) => setTimeout(ok, 200));
    }
    expect((await pedidoDe(pedidoId)).estado).toBe("cancelado");
  }

  /** Lo que diría el correo de un aviso (el render que congela la BD, por la plantilla). */
  async function correo(pedidoId: string, tipo: keyof typeof PLANTILLAS) {
    const [f] = await sql<{ render: Render }>(
      `select public._render_aviso(a) as render from public.avisos a
        where a.pedido_id = $1 and a.tipo = $2 order by a.id desc limit 1`,
      [pedidoId, tipo],
    );
    expect(f, `aviso ${tipo}`).toBeDefined();
    return PLANTILLAS[tipo](f.render, "https://saskesitashop.com.mx").parrafos.join(" ");
  }

  /** Cancelado por plazo con lo recibido de un pago incompleto: la compensación ya nació. */
  async function canceladoPorPlazo(clienta?: UsuarioPrueba) {
    const x = await conIncompleto(500, clienta);
    await vencerPago(x.p.pagoId, 1);
    await vencerHastaCancelar(x.p.id);
    const [c] = vivas(await compensacionesDe(x.p.id));
    expect(c).toMatchObject({ causa: "pago_incompleto", pago_id: x.p.pagoId, monto_de_pago: x.recibido });
    return { ...x, c };
  }

  it("1 · el helper suma monto − faltante, sigue igual tras otro rechazo y vale 0 al aprobar el resto", async () => {
    const { p, monto, recibido } = await conIncompleto();
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: recibido, bp: recibido, ok: true });

    // Regla única (B3-bis T23): una ronda posterior rechazada por otro motivo no lo cambia.
    await rechazar(p.pagoId, "otro");
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);

    // Se aprueba el resto: el pago queda aprobado con el total y el término vale 0 (sin doble cuenta).
    const r = await aprobarResto(aux, p.pagoId, monto);
    expect(r.error, r.error?.message).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await recibidoSinRegistrar(p.id)).toBe(0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, bp: monto, ok: true });

    const limpio = await pedir([{ precio: 300 }]);
    expect(await recibidoSinRegistrar(limpio.id)).toBe(0);
  }, 120_000);

  it("2 · la clienta cancela desde «Mi pedido»: se le ofrece lo recibido (reembolso o saldo a favor)", async () => {
    const { p, recibido } = await conIncompleto();
    const { codigo } = await codigoCancelacion(p);
    const r = datos<{ ok: boolean; compensacion_id: string }>(
      await DB.rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
        p_codigo: codigo,
        p_item_ids: null,
      }),
    );
    expect(r.ok).toBe(true);
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "clienta" });

    const cs = vivas(await compensacionesDe(p.id));
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({
      id: r.compensacion_id,
      causa: "revocacion",
      monto_de_pago: recibido,
      monto_de_saldo: 0,
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelaste_tu_compra");
    expect(aviso?.datos).toMatchObject({ compensacion_id: cs[0].id });
    expect(await correo(p.id, "cancelaste_tu_compra")).toContain(`Te devolvemos ${pesos(recibido)} de lo que pagaste.`);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 120_000);

  it("3 · la tienda cancela antes del envío: solo la administradora, y se le ofrece lo recibido", async () => {
    const { p, recibido } = await conIncompleto();
    const cancelar = (quien: UsuarioPrueba) =>
      quien.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA });

    // T3 se queda: con dinero recibido, la auxiliar no cancela.
    expect((await cancelar(aux)).error?.message).toContain("ROL_INSUFICIENTE");
    const r = await cancelar(jefa);
    expect(r.error, r.error?.message).toBeNull();

    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({
      causa: "cancelacion_con_pago",
      monto_de_pago: recibido,
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    const ofertas = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toEqual([
      expect.objectContaining({ compensacion_id: c.id, causa_cancelacion: CAUSA_PRUEBA }),
    ]);
    // La bitácora sigue diciendo cuánto llegó del pago incompleto.
    const [b] = await sql<{ d: Record<string, unknown> }>(
      `select datos_despues as d from public.auditoria_pedidos
        where registro_id = $1 and accion = 'CANCELAR_PANEL' order by id desc limit 1`,
      [p.id],
    );
    expect(b.d).toMatchObject({ recibido_sin_registrar: recibido });
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 120_000);

  it("4 · vence el plazo: nace «pago_incompleto» por lo recibido y cancelado_plazo lo dice con las opciones", async () => {
    const { p, recibido, c } = await canceladoPorPlazo();
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });
    expect(c).toMatchObject({
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
      monto_de_saldo: 0,
    });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toMatchObject({ compensacion_id: c.id, recibido, subio: true });
    // Un solo correo: no sale una oferta aparte.
    expect((await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida")).toEqual([]);

    const texto = await correo(p.id, "cancelado_plazo");
    expect(texto).toContain(`Ya nos habías transferido ${pesos(recibido)}: te los devolvemos.`);
    expect(texto).toContain(`• Reembolso por transferencia de ${pesos(recibido)}`);
    expect(texto).toContain(`• Saldo a favor de ${pesos(recibido)}`);
    // Elegir saca lo recibido del pago (revisión de T14) y el párrafo legal §4.6 va tal cual (R12).
    expect(texto).toContain(
      "Si todavía quieres tu pedido, no elijas: si eliges, ese dinero ya no cuenta para reactivarlo y tendrías que transferirnos el total.",
    );
    expect(texto).toContain("¿Ya habías transferido? Súbelo antes del");
    expect(texto).toContain(": si las piezas siguen disponibles, reactivamos tu pedido; si no, eliges reembolso o saldo a favor.");
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: recibido, kp: recibido, bp: 0, ok: true });
  }, 120_000);

  it("4 · sin intentos respeta la espera de 72 h de la 0047 y después compensa lo recibido", async () => {
    const { p, recibido } = await conIncompleto();
    for (let i = 0; i < 3; i++) await rechazar(p.pagoId, "otro");
    const [s] = await sql<{ sin: boolean }>("select public._pago_sin_subida($1) as sin", [p.pagoId]);
    expect(s.sin).toBe(true);

    await vencerPago(p.pagoId, 1);
    for (let i = 0; i < 3; i++) expect((await DB.rpc("liberar_reservas_vencidas")).error).toBeNull();
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");
    expect(await compensacionesDe(p.id)).toEqual([]);

    await vencerPago(p.pagoId, 73);
    await vencerHastaCancelar(p.id);
    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({ causa: "pago_incompleto", monto_de_pago: recibido });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toMatchObject({ compensacion_id: c.id, recibido, sin_intentos: true });
  }, 180_000);

  it("4 · reactivar antes de que elija: la compensación se anula y no se cobra ni devuelve dos veces", async () => {
    const { p, monto, c } = await canceladoPorPlazo();
    const r = datos<{ ok: boolean; reactivado: boolean; excedente_id: string | null }>(
      await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true, excedente_id: null });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");

    const [anulada] = (await compensacionesDe(p.id)).filter((k) => k.id === c.id);
    expect(anulada.estado).toBe("cancelada");
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, kp: 0, bp: monto, ok: true });
  }, 120_000);

  it("4 · reactivar después de que eligió reembolso (sin transferir): se anula y no queda nada por transferir", async () => {
    const { p, monto, c } = await canceladoPorPlazo();
    const e = datos<{ ok: boolean }>(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: c.id,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Titular de Prueba",
        p_banco: "Banco de Prueba",
        p_telefono_coincide: true,
        p_nota: "Lo eligió por WhatsApp desde su número",
      }),
    );
    expect(e.ok).toBe(true);
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)?.estado).toBe("por_transferir");

    const r = datos<{ ok: boolean; reactivado: boolean }>(
      await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true });
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)?.estado).toBe("cancelada");
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, kp: 0, ok: true });
  }, 120_000);

  /** La administradora le transfiere la compensación por la vía real (elección + marcar transferida). */
  async function transferirComp(compId: string, ref: string) {
    datos(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: compId,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Titular de Prueba",
        p_banco: "Banco de Prueba",
        p_telefono_coincide: true,
        p_nota: "Lo eligió por WhatsApp desde su número",
      }),
    );
    // El plazo de espera antes de transferir (disponible_desde) ya pasó.
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [compId]);
    const t = datos<{ ok: boolean }>(
      await jefa.sb.rpc("marcar_compensacion_transferida", { p_id: compId, p_referencia: ref, p_ruta: null }),
    );
    expect(t, JSON.stringify(t)).toMatchObject({ ok: true });
  }

  it("4 · ya devuelto: con solo el resto no se reactiva (RECIBIDO_YA_DEVUELTO) y «registrar y compensar» devuelve lo nuevo", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    await transferirComp(c.id, "SPEI-T14-A");
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)?.estado).toBe("transferido");

    // Solo llegó lo que pide el pago (monto): menos lo ya devuelto no lo cubre.
    const r = await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro());
    expect(r.error?.message).toContain("RECIBIDO_YA_DEVUELTO");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");

    const rc = datos<{ ok: boolean; compensacion_id: string }>(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: await rondaDe(p.pagoId),
        p_monto_recibido: monto,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: hoyCentro(),
      }),
    );
    expect(rc.ok).toBe(true);
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.find((k) => k.id === rc.compensacion_id)?.monto_de_pago).toBe(monto - recibido);
    expect(cs.reduce((s, k) => s + k.monto_de_pago, 0)).toBe(monto);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, bp: 0, ok: true });
  }, 120_000);

  it("4 · eligió saldo a favor desde «Mi pedido» (credito_emitido): con solo el resto no se reactiva", async () => {
    const u = await crearUsuario();
    const { p, monto, recibido, c } = await canceladoPorPlazo(u);
    datos(
      await DB.rpc("elegir_compensacion", {
        p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_compensacion_id: c.id, p_opcion: "credito",
        p_codigo: null, p_clabe: null, p_titular: null, p_banco: null,
      }),
    );
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)).toMatchObject({
      estado: "credito_emitido",
      monto_credito: recibido,
    });
    const r = await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro());
    expect(r.error?.message).toContain("RECIBIDO_YA_DEVUELTO");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
  }, 120_000);

  it("4 · ya devuelto y vuelve a transferir el total: se reactiva (T&C 4.7) sin devolver dos veces", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    await transferirComp(c.id, "SPEI-T14-B");

    // Lo recibido en total (lo primero más el total nuevo) menos lo devuelto cubre el pago.
    const r = datos<{ ok: boolean; reactivado: boolean; excedente_id: string | null }>(
      await aprobarResto(jefa, p.pagoId, monto + recibido, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true, excedente_id: null });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    // La compensación ya pagada se queda; no nace otra ni un excedente.
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.map((k) => [k.causa, k.estado, k.monto_de_pago])).toEqual([["pago_incompleto", "transferido", recibido]]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto + recibido, kp: recibido, bp: monto, ok: true });
  }, 120_000);

  it("4 · ya cancelado llega otra ronda incompleta: lo nuevo también se le ofrece (nada se queda en la bolsa)", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    // Sube 100 más y se rechaza otra vez por incompleto: ahora llegaron 400 (faltan 100).
    await rechazar(p.pagoId, "monto_incompleto", 100);
    const llegaron = monto - 100;
    expect(llegaron).toBeGreaterThan(recibido);
    expect(await recibidoSinRegistrar(p.id)).toBe(llegaron);

    // Una sola viva por pago (uq_compensaciones_pago_causa): la que no ha elegido crece y se le
    // vuelve a avisar con el monto nuevo.
    const inc = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.id, k.monto_de_pago, k.estado])).toEqual([[c.id, llegaron, "esperando_eleccion"]]);
    const ofertas = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toEqual([expect.objectContaining({ compensacion_id: c.id })]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: llegaron, bp: 0, ok: true });

    // Si después sube el resto y se reactiva, queda sin efecto.
    const r = datos<{ ok: boolean; reactivado: boolean }>(
      await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true });
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, kp: 0, bp: monto, ok: true });
  }, 120_000);

  it("4 · ya cancelado y con lo recibido ya elegido: otra ronda incompleta se rechaza sin tocar lo elegido", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    datos(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: c.id,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Titular de Prueba",
        p_banco: "Banco de Prueba",
        p_telefono_coincide: true,
        p_nota: "Lo eligió por WhatsApp desde su número",
      }),
    );
    // Una sola viva por pago (uq_compensaciones_pago_causa): el rechazo no debe chocar con ella.
    await rechazar(p.pagoId, "monto_incompleto", 100);
    const inc = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.id, k.monto_de_pago, k.estado])).toEqual([[c.id, recibido, "por_transferir"]]);
    // Lo nuevo se queda en la bolsa (sin pasarse del tope) hasta que la administradora lo atienda.
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto - 100, bp: monto - 100 - recibido, ok: true });
  }, 120_000);

  it("0 · un comprobante nuevo nunca trae «recibido» (solo lo fija el rechazo por monto incompleto)", async () => {
    const { p } = await conIncompleto();
    await enTransaccion(async (c: Client) => {
      const { rows } = await c.query(
        `insert into public.comprobantes (pago_id, archivo_url, origen, recibido)
         values ($1, $2, 'panel', 999) returning recibido`,
        [p.pagoId, `t14/recibido/${p.pagoId}.png`],
      );
      expect(rows[0].recibido).toBeNull();
    });
  }, 120_000);

  it("5 · el proveedor cancela la preventa con el anticipo incompleto: compensa lo recibido", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    const monto = await montoDe(p.pagoId);
    await rechazar(p.pagoId, "monto_incompleto", 100);
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");

    const r = datos<{ ok: boolean; total: boolean; compensacion_id: string | null }>(
      await jefa.sb.rpc("cancelar_preventa_renglones", {
        p_pedido_id: p.id,
        p_item_ids: p.itemIds,
        p_causa: "proveedor",
        p_motivo: "El proveedor canceló la preventa",
      }),
    );
    expect(r).toMatchObject({ ok: true, total: true });
    expect(r.compensacion_id).not.toBeNull();
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "proveedor" });
    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({
      id: r.compensacion_id,
      causa: "proveedor",
      monto_de_pago: monto - 100,
      estado: "esperando_eleccion",
      opciones: ["reembolso", "credito"],
    });
    const ofertas = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toEqual([expect.objectContaining({ compensacion_id: c.id })]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 120_000);

  it("6 · el tope cuenta lo recibido: hasta ahí sí, un peso más no", async () => {
    const { p, recibido } = await conIncompleto();
    await enTransaccion(async (c: Client) => {
      const insertar = (monto: number) =>
        errorSql(
          c,
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago)
           values ($1, 'revocacion', '{reembolso}', $2)`,
          [p.id, monto],
        );
      expect(await insertar(recibido + 1)).toContain("BOLSA_EXCEDIDA");
      expect(await insertar(recibido)).toBeNull();
      expect(await insertar(1)).toContain("BOLSA_EXCEDIDA");
    });
  }, 120_000);

  it("7 · regresión: con el resto aprobado y luego cancelado, se compensa el total una sola vez", async () => {
    const { p, monto } = await conIncompleto();
    expect((await aprobarResto(aux, p.pagoId, monto)).error).toBeNull();
    const r = await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA });
    expect(r.error, r.error?.message).toBeNull();

    const cs = vivas(await compensacionesDe(p.id));
    expect(cs).toHaveLength(1);
    expect(cs[0]).toMatchObject({ causa: "cancelacion_con_pago", monto_de_pago: monto });
    expect(await recibidoSinRegistrar(p.id)).toBe(0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: monto, bp: 0, ok: true });
  }, 120_000);

  it("7 · saldo de preventa incompleto al vencer, con y sin pena: lo que llegó del saldo se le devuelve aparte", async () => {
    for (const pena of [false, true]) {
      const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true }]);
      datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
      const pago = (await pagoSaldo(p.id))!.id as string;
      await rechazar(pago, "monto_incompleto", 100);
      const saldo = await montoDe(pago);
      const recibido = saldo - 100;
      expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
      const [{ anticipo, envio }] = await sql<{ anticipo: number; envio: number }>(
        `select (select sum(i.anticipo_monto) from public.pedido_items i where i.pedido_id = p.id)::float8 as anticipo,
                coalesce(p.envio_costo, 0)::float8 as envio
           from public.pedidos p where p.id = $1`,
        [p.id],
      );

      const res = await confirmado(async (c) => {
        await vencerSaldo(pago, 4, c);
        if (pena) {
          await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2, tope: "todo_lo_adelantado" }, c);
          await entregarAvisosSaldo(p.id, pago, undefined, c);
        }
        return vencerUno(p.id, pago, c);
      });
      expect(res).toBe("vencido");
      expect((await pedidoDe(p.id)).estado).toBe("cancelado");

      const cs = vivas(await compensacionesDe(p.id));
      const inc = cs.filter((k) => k.causa === "pago_incompleto");
      // La pena (6.9) es sobre lo adelantado: lo que llegó del saldo se ofrece aparte (reembolso o saldo a favor).
      expect(inc).toHaveLength(1);
      expect(inc[0]).toMatchObject({
        pago_id: pago,
        monto_de_pago: recibido,
        monto_de_saldo: 0,
        estado: "esperando_eleccion",
        opciones: ["reembolso", "credito"],
      });
      const total = cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0);
      expect(total, `pena=${pena}`).toBe(pena ? envio + recibido : anticipo + envio + recibido);
      const b = await bolsaCuadra(p.id);
      expect(b, JSON.stringify(b)).toMatchObject({ bp: pena ? anticipo : 0, ok: true });
      // Va en el mismo correo de la preventa vencida.
      const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "preventa_vencida");
      expect(aviso?.datos.compensacion_ids).toContain(inc[0].id);
    }
  }, 180_000);

  it("7 · con saldo a favor aplicado, al vencer sin pena se le devuelve todo (R + S): lo recibido no se come el saldo a favor", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 200);
    const p = await pedir([{ precio: 1000, preventa: true }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    await rechazar(pago, "monto_incompleto", 100);
    const recibido = (await montoDe(pago)) - 100;
    const b0 = await bolsaCuadra(p.id);
    expect(b0).toMatchObject({ s: 200, bs: 200 });

    const res = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      return vencerUno(p.id, pago, c);
    });
    expect(res).toBe("vencido");
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");

    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.find((k) => k.causa === "pago_incompleto")).toMatchObject({ monto_de_pago: recibido, monto_de_saldo: 0 });
    expect(cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0)).toBe(b0.r + b0.s);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, bs: 0, ok: true });
  }, 180_000);

  /** Preventa de $1000 (anticipo 500) que ya llegó, con el saldo incompleto (faltan $100) y vencida con la pena. */
  async function vencidaConPena() {
    const p = await preventaVerificada(jefa, [{ precio: 1000, preventa: true, stock: 1 }]);
    // B3 T7 (0047): la fecha de la transferencia no puede ser anterior al pedido; en la vida real es de antes.
    await sql("update public.pedidos set creado_en = now() - interval '30 days' where id = $1", [p.id]);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    await rechazar(pago, "monto_incompleto", 100);
    const saldo = await montoDe(pago);
    const res = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2, tope: "todo_lo_adelantado" }, c);
      await entregarAvisosSaldo(p.id, pago, undefined, c);
      return vencerUno(p.id, pago, c);
    });
    expect(res).toBe("vencido");
    const [inc] = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc).toMatchObject({ pago_id: pago, monto_de_pago: saldo - 100, estado: "esperando_eleccion" });
    return { p, pago, saldo, recibido: saldo - 100, inc };
  }

  it("7 · pena → reversa a tiempo → aprobar: lo recibido del saldo pasa al pago y no se devuelve además", async () => {
    const { p, pago, saldo, inc } = await vencidaConPena();
    // La clienta sí transfirió a tiempo: el panel adjunta su comprobante con la fecha del estado de cuenta.
    const a = datos<{ pena: { revertida: boolean } }>(
      await jefa.sb.rpc("adjuntar_comprobante_panel", {
        p_pago_id: pago,
        p_ruta: null,
        p_nota: "Lo vi en mi banco: transferencia a tiempo",
        p_sha256: null,
        p_fecha_transferencia: fechaCentro(-2),
      }),
    );
    expect(a.pena).toMatchObject({ revertida: true });

    const r = datos<{ ok: boolean; estado: string; excedente_id: string | null }>(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: pago,
        p_comprobante_ids: await rondaDe(pago),
        p_monto_recibido: saldo,
        p_referencia: null,
        p_modo: "surtir",
        p_fecha_transferencia: null,
      }),
    );
    expect(r).toMatchObject({ ok: true, estado: "pagado", excedente_id: null });
    expect((await compensacionesDe(p.id)).find((k) => k.id === inc.id)?.estado).toBe("cancelada");
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);
    const b = await bolsaCuadra(p.id);
    expect(b).toMatchObject({ kp: 0, bp: b.r, ok: true });
  }, 180_000);

  it("7 · pena y comprobante tardío: «registrar y compensar» no devuelve dos veces lo que llegó del saldo", async () => {
    const { p, pago, saldo, recibido } = await vencidaConPena();
    const envio = Number((await pedidoDe(p.id)).envio_costo ?? 0);
    // Fuera del plazo: no se revierte la pena; el pago se reabre como tardío.
    const a = datos<{ pena: { revertida: boolean } }>(
      await jefa.sb.rpc("adjuntar_comprobante_panel", {
        p_pago_id: pago,
        p_ruta: null,
        p_nota: "Transferencia tardía",
        p_sha256: null,
        p_fecha_transferencia: hoyCentro(),
      }),
    );
    expect(a.pena).toMatchObject({ revertida: false });

    const r = datos<{ ok: boolean; compensacion_id: string }>(
      await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: pago,
        p_comprobante_ids: await rondaDe(pago),
        p_monto_recibido: saldo,
        p_referencia: null,
        p_modo: "registrar_y_compensar",
        p_fecha_transferencia: hoyCentro(),
      }),
    );
    expect(r.ok).toBe(true);
    const cs = vivas(await compensacionesDe(p.id));
    // Lo nuevo es solo lo que faltaba; lo que ya llegó sigue en su «pago_incompleto».
    expect(cs.find((k) => k.id === r.compensacion_id)?.monto_de_pago).toBe(saldo - recibido);
    // Con la pena se retiene solo el anticipo: se devuelven el envío y el saldo completo, una vez.
    expect(cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0)).toBe(envio + saldo);
    expect(await bolsaCuadra(p.id)).toMatchObject({ ok: true });
  }, 180_000);

  /** Preventa de dos renglones (anticipo 50 % aprobado) que ya llegó: saldo pendiente y su id. */
  async function dosPreventasListas() {
    const p = await pedir([{ precio: 1000, preventa: true }, { precio: 600, preventa: true }]);
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    return { p, pago, saldo: await montoDe(pago) };
  }

  /** La clienta cancela desde «Mi pedido» por enlace (con código): renglones o todo (null). */
  async function cancelaLaClienta(p: Awaited<ReturnType<typeof pedir>>, itemIds: string[] | null) {
    const { codigo } = await codigoCancelacion(p);
    return datos<{ ok: boolean }>(
      await DB.rpc("cancelar_por_clienta", {
        p_numero: p.numero,
        p_token: p.token,
        p_auth_uid: null,
        p_codigo: codigo,
        p_item_ids: itemIds,
      }),
    );
  }

  const anticipoDe = async (itemId: string) =>
    Number((await sql<{ a: string }>("select anticipo_monto as a from public.pedido_items where id = $1", [itemId]))[0].a);

  /**
   * Revocación (la clienta cancela su preventa): lo recibido que nace con ella va solo en «Cancelaste tu
   * compra» (lista todo lo de su creado_en), sin un «compensacion_ofrecida» suelto por el mismo dinero.
   */
  async function soloEnCancelasteTuCompra(pedidoId: string, compId: string, frase: string) {
    const sueltas = (await avisosDe(pedidoId)).filter(
      (a) => a.tipo === "compensacion_ofrecida" && a.datos.compensacion_id === compId,
    );
    expect(sueltas).toEqual([]);
    expect(await correo(pedidoId, "cancelaste_tu_compra")).toContain(frase);
  }

  it("8 · revocación parcial con el saldo incompleto: lo recibido no cambia, lo que falta baja y al final se devuelve todo", async () => {
    const { p, pago, saldo } = await dosPreventasListas();
    const recibido = 200;
    await rechazar(pago, "monto_incompleto", saldo - recibido);
    const r0 = (await bolsaCuadra(p.id)).r;

    // La clienta cancela el renglón más caro: el saldo baja, pero lo que llegó sigue siendo lo mismo.
    expect((await cancelaLaClienta(p, [p.itemIds[0]])).ok).toBe(true);
    const saldoNuevo = await montoDe(pago);
    expect(saldoNuevo).toBeLessThan(saldo);
    expect(saldoNuevo).toBeGreaterThan(recibido);
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
    expect(await conIncompletoMontos(pago, saldoNuevo)).toMatchObject({ recibido, faltante: saldoNuevo - recibido });
    const b1 = await bolsaCuadra(p.id);
    expect(b1).toMatchObject({ r: r0, ok: true });
    expect(b1.kp).toBe(await anticipoDe(p.itemIds[0]));

    // Luego cancela todo lo que queda: entre las dos se le devuelve el anticipo más lo que llegó del saldo.
    expect((await cancelaLaClienta(p, null)).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.reduce((s, k) => s + k.monto_de_pago, 0)).toBe(r0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: r0, bp: 0, ok: true });
  }, 180_000);

  it("8 · revocación parcial cuando lo recibido ya cubre el saldo nuevo: se liquida con eso y lo de más es un excedente", async () => {
    const { p, pago, saldo } = await dosPreventasListas();
    const recibido = saldo - 100;
    await rechazar(pago, "monto_incompleto", 100);
    const r0 = (await bolsaCuadra(p.id)).r;
    const anticipoA = await anticipoDe(p.itemIds[0]);

    expect((await cancelaLaClienta(p, [p.itemIds[0]])).ok).toBe(true);
    const [g] = await sql<{ estado: string; monto: string; monto_recibido: string }>(
      "select estado::text as estado, monto, monto_recibido from public.pagos where id = $1",
      [pago],
    );
    const saldoNuevo = Number(g.monto);
    expect(saldoNuevo).toBeLessThan(recibido);
    expect({ estado: g.estado, recibido: Number(g.monto_recibido) }).toEqual({ estado: "aprobado", recibido });
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect(await recibidoSinRegistrar(p.id)).toBe(0);

    const cs = vivas(await compensacionesDe(p.id));
    const exc = cs.find((k) => k.causa === "excedente");
    expect(exc).toMatchObject({ pago_id: pago, monto_de_pago: recibido - saldoNuevo, opciones: ["reembolso", "credito"] });
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "pago_de_mas");
    expect(aviso?.datos).toMatchObject({ compensacion_id: exc!.id, monto: recibido - saldoNuevo });
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: r0, kp: anticipoA + recibido - saldoNuevo, ok: true });

    // Cancela lo que queda (ya pagado, sin enviar): en total se le devuelve todo lo que pagó.
    expect((await cancelaLaClienta(p, null)).ok).toBe(true);
    const todas = vivas(await compensacionesDe(p.id));
    expect(todas.reduce((s, k) => s + k.monto_de_pago, 0)).toBe(r0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: r0, bp: 0, ok: true });
  }, 180_000);

  it("9 · revocar la preventa de un mixto con el saldo incompleto: el saldo se cierra y lo que llegó se le ofrece", async () => {
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    const saldo = await montoDe(pago);
    await rechazar(pago, "monto_incompleto", 100);
    const recibido = saldo - 100;
    const r0 = (await bolsaCuadra(p.id)).r;

    expect((await cancelaLaClienta(p, [p.itemIds[1]])).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    const [g] = await sql<{ cerrado_en: string | null }>("select cerrado_en from public.pagos where id = $1", [pago]);
    expect(g.cerrado_en).not.toBeNull();

    const cs = vivas(await compensacionesDe(p.id));
    const inc = cs.filter((k) => k.causa === "pago_incompleto");
    expect(inc).toHaveLength(1);
    expect(inc[0]).toMatchObject({ pago_id: pago, monto_de_pago: recibido, estado: "esperando_eleccion" });
    // Revisión de T15: un solo correo por ese dinero. «Cancelaste tu compra» ya lo lista (mismo
    // creado_en); sin la oferta suelta.
    await soloEnCancelasteTuCompra(p.id, inc[0].id, `${pesos(recibido)} de lo que ya nos habías transferido de un pago que quedó incompleto`);
    // Lo que se le devuelve: el anticipo de la preventa revocada y lo que llegó del saldo.
    expect(cs.reduce((s, k) => s + k.monto_de_pago, 0)).toBe((await anticipoDe(p.itemIds[1])) + recibido);
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: r0, ok: true });
  }, 180_000);

  it("9 · lo mismo con mucho saldo a favor aplicado: lo que llegó del saldo se ofrece antes y no se pierde", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 700);
    const p = await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta: u, usarSaldo: true });
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    const saldo = await montoDe(pago);
    await rechazar(pago, "monto_incompleto", 100);
    const recibido = saldo - 100;
    const b0 = await bolsaCuadra(p.id);
    expect(b0.s).toBe(700);

    expect((await cancelaLaClienta(p, [p.itemIds[1]])).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.find((k) => k.causa === "pago_incompleto")).toMatchObject({ pago_id: pago, monto_de_pago: recibido });
    // Se le devuelve el anticipo de la preventa revocada (de lo que quede de dinero y luego del saldo) y lo que llegó.
    const anticipo = await anticipoDe(p.itemIds[1]);
    expect(cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0)).toBe(anticipo + recibido);
    const b = await bolsaCuadra(p.id);
    expect(b, JSON.stringify(b)).toMatchObject({ ok: true });
    expect(b.bp + b.bs).toBe(b0.r + b0.s - anticipo - recibido);
  }, 180_000);

  // ─── B4-bis T15 · las vías que faltaban y sus candados contra el doble pago ─────────────────

  /** Mixto atrasado (300 de existencia + preventa de 1000) con el cargo del envío aparte ya pedido. */
  async function mixtoConCargo(clienta?: UsuarioPrueba) {
    const p = clienta
      ? await pedir([{ precio: 300 }, { precio: 1000, preventa: true }], { clienta, usarSaldo: true })
      : await pedir([{ precio: 300 }, { precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    await atrasar([p.itemIds[1]], 1);
    const cargo = datos<{ pago_id: string }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    ).pago_id;
    return { p, cargo, montoCargo: await montoDe(cargo) };
  }

  /** Rechaza por «monto incompleto» la ronda que YA está abierta (sin subir otro comprobante). */
  async function rechazarAbierta(pagoId: string, falta: number) {
    return aux.sb.rpc("rechazar_revision", {
      p_pago_id: pagoId,
      p_comprobante_ids: await rondaDe(pagoId),
      p_motivo: "Llegó solo una parte del monto",
      p_tipo: "monto_incompleto",
      p_faltante: falta,
    });
  }

  /** La única «pago_incompleto» viva del cargo, con su correo, que dice de qué es ese dinero. */
  async function ofrecidoDelCargo(pedidoId: string, cargo: string, recibido: number) {
    const inc = vivas(await compensacionesDe(pedidoId)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.pago_id, k.monto_de_pago, k.monto_de_saldo, k.estado])).toEqual([
      [cargo, recibido, 0, "esperando_eleccion"],
    ]);
    expect(inc[0].opciones).toEqual(["reembolso", "credito"]);
    const ofertas = (await avisosDe(pedidoId)).filter((a) => a.tipo === "compensacion_ofrecida");
    expect(ofertas.map((a) => a.datos)).toContainEqual(expect.objectContaining({ compensacion_id: inc[0].id }));
    const texto = await correo(pedidoId, "compensacion_ofrecida");
    expect(texto).toContain(
      "Te devolvemos lo que ya nos habías transferido para el envío aparte de tus piezas en existencia: ese cargo ya no se cobra.",
    );
    expect(texto).toContain(`• Reembolso por transferencia de ${pesos(recibido)}`);
    return inc[0];
  }

  it("T15·1 · el «3i» después de la llegada cierra el cargo incompleto: lo que llegó del envío aparte se le ofrece", async () => {
    const { p, cargo, montoCargo } = await mixtoConCargo();
    await conComprobante(cargo);
    // La ronda abierta impide que la llegada cierre el cargo (_cerrar_envio_extra).
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const r = datos<{ ok: boolean; cerrado?: boolean }>(await rechazarAbierta(cargo, 1));
    expect(r).toMatchObject({ ok: true, cerrado: true });

    await ofrecidoDelCargo(p.id, cargo, montoCargo - 1);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    expect(await bolsaCuadra(p.id)).toMatchObject({ ok: true });
  }, 180_000);

  it("T15·1 · la llegada cierra el cargo incompleto (se le ofrece) y al vencer el saldo sin pena no se ofrece otra vez", async () => {
    const { p, cargo, montoCargo } = await mixtoConCargo();
    // Antes de la llegada: el rechazo le da otro plazo y el cargo sigue vivo; nada se ofrece aún.
    await rechazar(cargo, "monto_incompleto", 1);
    const recibido = montoCargo - 1;
    expect(vivas(await compensacionesDe(p.id))).toEqual([]);

    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const [g] = await sql<{ cerrado_en: string | null }>("select cerrado_en from public.pagos where id = $1", [cargo]);
    expect(g.cerrado_en).not.toBeNull();
    const inc = await ofrecidoDelCargo(p.id, cargo, recibido);
    const b0 = await bolsaCuadra(p.id);
    expect(b0).toMatchObject({ ok: true });

    // Vence el saldo sin pena: lo adelantado de la preventa va a saldo a favor; lo del cargo ya se ofreció.
    const pago = (await pagoSaldo(p.id))!.id as string;
    const res = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      return vencerUno(p.id, pago, c);
    });
    expect(res).toBe("vencido");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.filter((k) => k.causa === "pago_incompleto").map((k) => k.id)).toEqual([inc.id]);
    const anticipo = await anticipoDe(p.itemIds[1]);
    expect(cs.find((k) => k.causa === "no_liquidado")).toMatchObject({ monto_de_pago: anticipo });
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: b0.r, bp: b0.bp - anticipo, ok: true });
  }, 180_000);

  it("T15·1 · revocar la preventa con el cargo incompleto y saldo a favor aplicado: el envío aparte se ofrece antes y no se pierde", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 700);
    const { p, cargo, montoCargo } = await mixtoConCargo(u);
    await rechazar(cargo, "monto_incompleto", 1);
    const recibido = montoCargo - 1;
    const b0 = await bolsaCuadra(p.id);
    expect(b0.s).toBe(700);

    expect((await cancelaLaClienta(p, [p.itemIds[1]])).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    const inc = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.pago_id, k.monto_de_pago, k.monto_de_saldo, k.estado])).toEqual([
      [cargo, recibido, 0, "esperando_eleccion"],
    ]);
    // Revisión de T15: un solo correo por ese dinero, «Cancelaste tu compra», que dice de qué es.
    await soloEnCancelasteTuCompra(
      p.id,
      inc[0].id,
      `${pesos(recibido)} de lo que ya nos habías transferido para el envío aparte de tus piezas en existencia`,
    );
    // Se le devuelve lo adelantado por la preventa (del dinero que quede y luego del saldo) y lo del cargo.
    const anticipo = await anticipoDe(p.itemIds[1]);
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0)).toBe(anticipo + recibido);
    const b = await bolsaCuadra(p.id);
    expect(b, JSON.stringify(b)).toMatchObject({ ok: true });
    expect(b.bp + b.bs).toBe(b0.r + b0.s - anticipo - recibido);
  }, 180_000);

  /** La compensación «pago_incompleto» queda por transferir (la administradora registró su elección). */
  async function porTransferir(compId: string) {
    datos(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: compId,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Titular de Prueba",
        p_banco: "Banco de Prueba",
        p_telefono_coincide: true,
        p_nota: "Lo eligió por WhatsApp desde su número",
      }),
    );
  }
  const anulaciones = (pedidoId: string) =>
    sql<{ antes: Record<string, unknown>; despues: Record<string, unknown> }>(
      `select datos_antes as antes, datos_despues as despues from public.auditoria_pedidos
        where registro_id = $1 and accion = 'ANULAR_RECIBIDO' order by id`,
      [pedidoId],
    );

  it("T15·2 · reactivar con el reembolso «por transferir»: queda en la bitácora y la tienda recibe «no lo transfieras»", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    await porTransferir(c.id);
    const r = datos<{ ok: boolean; reactivado: boolean }>(
      await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()),
    );
    expect(r).toMatchObject({ ok: true, reactivado: true });

    const [b] = await anulaciones(p.id);
    expect(b?.antes).toEqual({ compensaciones: [{ compensacion_id: c.id, estado: "por_transferir", monto: recibido }] });
    expect(b?.despues).toMatchObject({ pago_id: p.pagoId, reactivado: true });
    const tienda = (await avisosDe(p.id)).filter((a) => a.tipo === "tienda_reembolso_por_transferir" && a.datos.anulado);
    expect(tienda.map((a) => [a.para, a.datos])).toEqual([["tienda", { compensacion_id: c.id, anulado: true }]]);
    const texto = await correo(p.id, "tienda_reembolso_por_transferir");
    expect(texto).toContain(`Se anuló el reembolso de ${pesos(recibido)}`);
    expect(texto).toContain("No lo transfieras.");
  }, 180_000);

  it("T15·2 · reactivar antes de que elija: la bitácora lo registra, sin aviso a la tienda", async () => {
    const { p, monto, recibido, c } = await canceladoPorPlazo();
    datos(await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro()));
    const [b] = await anulaciones(p.id);
    expect(b?.antes).toEqual({
      compensaciones: [{ compensacion_id: c.id, estado: "esperando_eleccion", monto: recibido }],
    });
    expect((await avisosDe(p.id)).filter((a) => a.tipo === "tienda_reembolso_por_transferir")).toEqual([]);
  }, 180_000);

  const miPedido = async (p: { numero: string; token: string }, clienta?: UsuarioPrueba) =>
    datos<{ cancelar: { reactivable?: boolean } }>(
      await DB.rpc("mi_pedido", {
        p_numero: p.numero,
        p_token: clienta ? null : p.token,
        p_auth_uid: clienta?.userId ?? null,
      }),
    );
  const ADVERTENCIA = "Si todavía quieres tu pedido, no elijas";

  it("T15·3 · reactivable: el aviso lo dice, «Mi pedido» lo sabe y la oferta que crece lleva la advertencia", async () => {
    const { p, monto } = await canceladoPorPlazo();
    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toMatchObject({ reactivable: true });
    expect(await correo(p.id, "cancelado_plazo")).toContain(ADVERTENCIA);
    expect((await miPedido(p)).cancelar.reactivable).toBe(true);

    // Otra ronda incompleta ya cancelado: su correo «compensacion_ofrecida» dice lo mismo que «Mi pedido».
    await rechazar(p.pagoId, "monto_incompleto", 100);
    expect(await recibidoSinRegistrar(p.id)).toBe(monto - 100);
    expect(await correo(p.id, "compensacion_ofrecida")).toContain(ADVERTENCIA);
  }, 180_000);

  it("T15·3 · con saldo a favor usado (credito_devuelto) ya no se reactiva: ni el correo ni «Mi pedido» lo advierten", async () => {
    const u = await crearUsuario();
    await darSaldo(u.clienteId!, 100);
    const p = await pedir([{ precio: 500 }], { clienta: u, usarSaldo: true });
    const monto = await montoDe(p.pagoId);
    await rechazar(p.pagoId, "monto_incompleto");
    await vencerPago(p.pagoId, 1);
    await vencerHastaCancelar(p.id);
    expect((await pedidoDe(p.id)).credito_devuelto).toBe(true);
    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({ causa: "pago_incompleto", monto_de_pago: monto - FALTA });

    const aviso = (await avisosDe(p.id)).find((a) => a.tipo === "cancelado_plazo");
    expect(aviso?.datos).toMatchObject({ compensacion_id: c.id });
    expect(aviso?.datos).not.toHaveProperty("reactivable");
    const texto = await correo(p.id, "cancelado_plazo");
    expect(texto).toContain(`Ya nos habías transferido ${pesos(monto - FALTA)}: te los devolvemos.`);
    expect(texto).not.toContain(ADVERTENCIA);
    expect((await miPedido(p, u)).cancelar.reactivable).toBe(false);
    // Es la misma regla que aplica el panel al aprobar.
    const r = await aprobarResto(jefa, p.pagoId, monto, "surtir", hoyCentro());
    expect(r.error?.message).toContain("NO_REACTIVABLE");
  }, 180_000);

  it("T15·4 · con lo recibido ya ofrecido, una ronda incompleta posterior no puede fijar menos (FALTANTE_INVALIDO)", async () => {
    const { p, recibido, c } = await canceladoPorPlazo();
    await conComprobante(p.pagoId);
    const menos = await rechazarAbierta(p.pagoId, FALTA + 50);
    expect(menos.error?.message).toContain("FALTANTE_INVALIDO");
    // Nada cambió: lo recibido y lo ofrecido siguen igual y la ronda sigue en revisión.
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
    expect((await compensacionesDe(p.id)).find((k) => k.id === c.id)?.monto_de_pago).toBe(recibido);
    // El mismo acumulado (incluye lo ya ofrecido) sí entra.
    expect((await rechazarAbierta(p.pagoId, FALTA)).error).toBeNull();
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 180_000);

  it("T15·4 · contra-prueba: sin «pago_incompleto» viva (pedido abierto), una ronda posterior sí puede fijar menos", async () => {
    const { p, recibido } = await conIncompleto();
    await rechazar(p.pagoId, "monto_incompleto", FALTA + 50);
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido - 50);
    expect(await bolsaCuadra(p.id)).toMatchObject({ ok: true });
  }, 180_000);

  // B4-bis T18b (n.º 1): toda cancelación ya ofreció lo recibido (la compensación de la cancelación, sin
  // pago_id, lo incluye). Con el pedido cancelado, una ronda tardía que fijara menos bajaría R y no lo
  // ofrecido: la bolsa quedaba negativa (bp = −100 en el caso de la revisión).
  it("T15·4 · ya cancelado por la tienda (sin «pago_incompleto»): una ronda tardía no puede fijar menos", async () => {
    const { p, recibido } = await conIncompleto();
    datos(await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA, p_destino: "ofrecer_eleccion" }));
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const [c] = vivas(await compensacionesDe(p.id));
    expect(c).toMatchObject({ causa: "cancelacion_con_pago", pago_id: null, monto_de_pago: recibido });

    await conComprobante(p.pagoId);
    const menos = await rechazarAbierta(p.pagoId, FALTA + 100);
    expect(menos.error?.message).toContain("FALTANTE_INVALIDO");
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
    // El mismo acumulado sí entra (no hay nada nuevo que ofrecer) y la bolsa cuadra.
    expect((await rechazarAbierta(p.pagoId, FALTA)).error).toBeNull();
    expect(vivas(await compensacionesDe(p.id)).map((k) => [k.causa, k.monto_de_pago])).toEqual([
      ["cancelacion_con_pago", recibido],
    ]);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 180_000);

  it("T15·4 · ya cancelado por la revocación total de la clienta: una ronda tardía del saldo no puede fijar menos", async () => {
    const { p, pago, saldo } = await dosPreventasListas();
    const recibido = 200;
    await rechazar(pago, "monto_incompleto", saldo - recibido);
    await conComprobante(pago);
    expect((await cancelaLaClienta(p, null)).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const b0 = await bolsaCuadra(p.id);
    expect(b0).toMatchObject({ bp: 0, ok: true });

    const menos = await rechazarAbierta(pago, saldo - recibido + 50);
    expect(menos.error?.message).toContain("FALTANTE_INVALIDO");
    expect(await recibidoSinRegistrar(p.id)).toBe(recibido);
    expect((await rechazarAbierta(pago, saldo - recibido)).error).toBeNull();
    expect(await bolsaCuadra(p.id)).toMatchObject({ r: b0.r, bp: 0, ok: true });
  }, 180_000);

  it("T15·5 · con el pedido vivo, una compensación manual no puede tomar lo recibido sin registrar", async () => {
    const p = await pedir([{ precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    await rechazar(pago, "monto_incompleto", 100);
    const rec = await recibidoSinRegistrar(p.id);
    expect(rec).toBeGreaterThan(0);
    const { bp } = await bolsaCuadra(p.id);
    const manual = (monto: number) =>
      jefa.sb.rpc("registrar_compensacion_manual", {
        p_pedido_id: p.id,
        p_causa: "cancelacion_con_pago",
        p_monto_de_pago: monto,
        p_opciones: ["reembolso", "credito"],
        p_nota: "Acordado con la clienta por WhatsApp",
      });
    expect((await manual(bp - rec + 1)).error?.message).toContain("BOLSA_EXCEDIDA");
    expect((await manual(bp - rec)).error).toBeNull();
    // Lo recibido sigue en la bolsa para el pago: aprobar el resto no devuelve nada dos veces.
    expect((await aprobarResto(jefa, pago, await montoDe(pago))).error).toBeNull();
    expect(await bolsaCuadra(p.id)).toMatchObject({ ok: true });
  }, 180_000);

  /** Compensación manual de la administradora (reclamo de paquetería del día anterior). */
  const manualDe = (pedidoId: string, causa: "cancelacion_con_pago" | "paqueteria") => (monto: number) =>
    jefa.sb.rpc("registrar_compensacion_manual", {
      p_pedido_id: pedidoId,
      p_causa: causa,
      p_monto_de_pago: monto,
      p_opciones: ["reembolso", "credito"],
      p_nota: "Acordado con la clienta por WhatsApp",
      // Un día atrás: el reloj del contenedor de la BD a veces va atrás del de la Mac (AVISO_FUTURO).
      p_reclamado_en: causa === "paqueteria" ? new Date(Date.now() - 86_400_000).toISOString() : null,
    });

  // Revisión de T15: lo recibido de un pago CERRADO ya se le ofreció («pago_incompleto», en Kp y fuera
  // de Bp). El tope no lo vuelve a restar: solo aparta lo de un pago que sigue abierto.
  it("T15·5 · un pago cerrado y ya ofrecido no se resta dos veces: tras el «3i», la manual por Bp completo entra", async () => {
    const { p, cargo, montoCargo } = await mixtoConCargo();
    await conComprobante(cargo);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    expect(datos<{ cerrado?: boolean }>(await rechazarAbierta(cargo, 1))).toMatchObject({ cerrado: true });
    await ofrecidoDelCargo(p.id, cargo, montoCargo - 1);
    expect(await recibidoSinRegistrar(p.id)).toBe(montoCargo - 1);

    const { bp } = await bolsaCuadra(p.id);
    expect(bp).toBeGreaterThan(0);
    const manual = manualDe(p.id, "cancelacion_con_pago");
    expect((await manual(bp + 1)).error?.message).toContain("BOLSA_EXCEDIDA");
    const r = await manual(bp);
    expect(r.error, r.error?.message).toBeNull();
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 180_000);

  it("T15·5 · mixto con el saldo incompleto que vence: lo de existencia sigue y su reclamo de paquetería toma Bp completo", async () => {
    // El reclamo es de un día atrás: la compra fue antes (B7-ter T1, D-a).
    const p = await pedirDeHaceUnMes([{ precio: 300 }, { precio: 1000, preventa: true }]);
    await pagar(jefa, p.pagoId);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const pago = (await pagoSaldo(p.id))!.id as string;
    await rechazar(pago, "monto_incompleto", 100);
    const recibido = (await montoDe(pago)) - 100;
    const res = await confirmado(async (c) => {
      await vencerSaldo(pago, 4, c);
      return vencerUno(p.id, pago, c);
    });
    expect(res).toBe("vencido");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    // Lo que llegó del saldo ya se le ofreció (y el pago quedó cerrado).
    const inc = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.pago_id, k.monto_de_pago])).toEqual([[pago, recibido]]);

    const { bp } = await bolsaCuadra(p.id);
    expect(bp).toBeGreaterThan(0);
    const reclamo = manualDe(p.id, "paqueteria");
    expect((await reclamo(bp + 1)).error?.message).toContain("BOLSA_EXCEDIDA");
    const r = await reclamo(bp);
    expect(r.error, r.error?.message).toBeNull();
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 180_000);

  // Revisión de T15: pedir de nuevo el envío aparte con el cargo anterior vencido e incompleto cierra
  // ese cargo (envio_extra_vencido) y en la misma llamada nace uno nuevo: el correo no puede decir
  // «ese cargo ya no se cobra».
  it("T15·1 · el cargo anterior vencido e incompleto: se ofrece lo que llegó y el correo dice que hay un cargo nuevo", async () => {
    const { p, cargo, montoCargo } = await mixtoConCargo();
    await rechazar(cargo, "monto_incompleto", 1);
    await vencerPago(cargo, 1);
    const nuevo = datos<{ pago_id: string; ya_existe?: boolean }>(
      await DB.rpc("pedir_envio_existencia", { p_numero: p.numero, p_token: p.token, p_auth_uid: null }),
    );
    expect(nuevo.pago_id).not.toBe(cargo);
    const [viejo] = await sql<{ cerrado_motivo: string | null }>(
      "select cerrado_motivo from public.pagos where id = $1",
      [cargo],
    );
    expect(viejo.cerrado_motivo).toBe("envio_extra_vencido");
    expect(await montoDe(nuevo.pago_id)).toBe(montoCargo);

    const inc = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.pago_id, k.monto_de_pago, k.estado])).toEqual([
      [cargo, montoCargo - 1, "esperando_eleccion"],
    ]);
    // B4-bis T18b (n.º 8): la nota que lee el panel tampoco dice «ya no se cobra»: hay un cargo nuevo.
    expect(inc[0].nota).toBe("Lo que llegó del cargo anterior del envío aparte, que venció (hay un cargo nuevo)");
    const texto = await correo(p.id, "compensacion_ofrecida");
    expect(texto).not.toContain("ya no se cobra");
    expect(texto).toContain(
      "Te devolvemos lo que ya nos habías transferido para el cargo anterior del envío aparte de tus piezas en existencia, que venció sin completarse. El envío que volviste a pedir tiene un cargo nuevo, independiente de esta devolución.",
    );
    expect(texto).toContain(`• Reembolso por transferencia de ${pesos(montoCargo - 1)}`);
    expect(await bolsaCuadra(p.id)).toMatchObject({ ok: true });
  }, 180_000);

  it("T15·1 · ya cancelado, cerrar sin aviso el comprobante tardío del cargo incompleto no ofrece otra vez lo que llegó", async () => {
    const { p, cargo, montoCargo } = await mixtoConCargo();
    await rechazar(cargo, "monto_incompleto", 1);
    const r = await jefa.sb.rpc("cancelar_pedido_panel", { p_pedido_id: p.id, p_motivo: CAUSA_PRUEBA });
    expect(r.error, r.error?.message).toBeNull();
    const antes = vivas(await compensacionesDe(p.id));
    const b0 = await bolsaCuadra(p.id);
    // La cancelación ya devolvió todo, también lo que llegó del cargo (está en R).
    expect(b0).toMatchObject({ bp: 0, ok: true });
    expect(antes.reduce((s, k) => s + k.monto_de_pago, 0)).toBe(b0.r);
    expect(b0.r).toBeGreaterThanOrEqual(montoCargo - 1);
    const [g0] = await sql<{ cerrado_en: string | null }>("select cerrado_en from public.pagos where id = $1", [cargo]);
    expect(g0.cerrado_en).toBeNull();

    // Llega un comprobante tardío del cargo y la administradora lo cierra sin aviso (0047): el cargo
    // se cierra y el trigger no ofrece nada nuevo.
    await conComprobante(cargo);
    const ofertas0 = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida").length;
    datos(
      await jefa.sb.rpc("cerrar_revision_sin_aviso", {
        p_pago_id: cargo,
        p_motivo: "duplicado",
        p_nota: "Es el mismo comprobante que ya revisamos",
      }),
    );
    const [g] = await sql<{ cerrado_en: string | null }>("select cerrado_en from public.pagos where id = $1", [cargo]);
    expect(g.cerrado_en).not.toBeNull();
    expect(vivas(await compensacionesDe(p.id)).map((k) => [k.id, k.monto_de_pago])).toEqual(
      antes.map((k) => [k.id, k.monto_de_pago]),
    );
    expect((await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida")).toHaveLength(ofertas0);
    expect(await bolsaCuadra(p.id)).toMatchObject({ bp: 0, ok: true });
  }, 180_000);

  // Revisión de T15 (ronda 2): con el pedido ya cancelado, la compensación de la cancelación (sin pago_id,
  // de _bolsa_caida) ya incluyó lo que llegó del cargo; Bp sigue > 0 solo por lo que retuvo la pena L2.
  // Si el cargo se cierra después (el «3i», cerrar sin aviso) o su ronda se rechaza por «monto
  // incompleto», no se ofrece otra vez: se topa con Bp menos lo retenido.

  /**
   * Mixto con el cargo del envío aparte en revisión desde antes de la llegada hasta que vence el saldo
   * con la pena (retiene lo adelantado; el pedido queda «pagado») y la clienta cancela todo. Con
   * `conRecibido`, antes hubo una ronda del cargo rechazada por «monto incompleto» (faltaba $1).
   */
  async function canceladaConPenaYCargoEnRevision(conRecibido: boolean) {
    const { p, cargo, montoCargo } = await mixtoConCargo();
    if (conRecibido) await rechazar(cargo, "monto_incompleto", 1);
    await conComprobante(cargo);
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    const res = await confirmado(async (c) => {
      await vencerSaldo(saldo, 4, c);
      await fijarRegla(p.id, { regla: "retener", acepto: true, version: l2, tope: "todo_lo_adelantado" }, c);
      await entregarAvisosSaldo(p.id, saldo, undefined, c);
      return vencerUno(p.id, saldo, c);
    });
    expect(res).toBe("vencido");
    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    const [g] = await sql<{ cerrado_en: string | null }>("select cerrado_en from public.pagos where id = $1", [cargo]);
    expect(g.cerrado_en, "con la ronda abierta el cargo sigue vivo").toBeNull();

    expect((await cancelaLaClienta(p, null)).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const retenido = await anticipoDe(p.itemIds[1]);
    const b0 = await bolsaCuadra(p.id);
    // La revocación ya devolvió todo menos lo retenido (también lo que llegó del cargo, que está en R).
    expect(b0, JSON.stringify(b0)).toMatchObject({ bp: retenido, ok: true });
    expect(vivas(await compensacionesDe(p.id)).reduce((s, k) => s + k.monto_de_pago, 0)).toBe(b0.r - retenido);
    return { p, cargo, montoCargo, retenido };
  }

  it.each(["otro", "cerrar_sin_aviso", "monto_incompleto"] as const)(
    "T15·1 · ya cancelado con la pena retenida: cerrar el cargo incompleto (%s) no vuelve a ofrecer lo que llegó",
    async (como) => {
      const { p, cargo, retenido } = await canceladaConPenaYCargoEnRevision(true);
      const antes = vivas(await compensacionesDe(p.id));
      const ofertas0 = (await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida").length;

      if (como === "cerrar_sin_aviso") {
        datos(
          await jefa.sb.rpc("cerrar_revision_sin_aviso", {
            p_pago_id: cargo,
            p_motivo: "duplicado",
            p_nota: "Es el mismo comprobante que ya revisamos",
          }),
        );
      } else if (como === "otro") {
        const r = await aux.sb.rpc("rechazar_revision", {
          p_pago_id: cargo,
          p_comprobante_ids: await rondaDe(cargo),
          p_motivo: "La imagen no se lee.",
          p_tipo: "otro",
          p_faltante: null,
        });
        expect(r.error, r.error?.message).toBeNull();
      } else {
        datos(await rechazarAbierta(cargo, 1));
      }
      const [g] = await sql<{ cerrado_en: string | null }>("select cerrado_en from public.pagos where id = $1", [cargo]);
      expect(g.cerrado_en).not.toBeNull();

      const cs = vivas(await compensacionesDe(p.id));
      expect(cs.filter((k) => k.causa === "pago_incompleto")).toEqual([]);
      expect(cs.map((k) => [k.id, k.monto_de_pago])).toEqual(antes.map((k) => [k.id, k.monto_de_pago]));
      expect((await avisosDe(p.id)).filter((a) => a.tipo === "compensacion_ofrecida")).toHaveLength(ofertas0);
      const b = await bolsaCuadra(p.id);
      expect(cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0)).toBe(b.r - retenido);
      expect(b, JSON.stringify(b)).toMatchObject({ bp: retenido, ok: true });
    },
    240_000,
  );

  it("T15·1 · ya cancelado con la pena retenida: lo que llega del cargo DESPUÉS de cancelar sí se le ofrece", async () => {
    const { p, cargo, montoCargo, retenido } = await canceladaConPenaYCargoEnRevision(false);
    // La ronda que seguía abierta se rechaza por «monto incompleto»: eso llegó después de la revocación.
    datos(await rechazarAbierta(cargo, 1));
    await ofrecidoDelCargo(p.id, cargo, montoCargo - 1);
    const b = await bolsaCuadra(p.id);
    const cs = vivas(await compensacionesDe(p.id));
    expect(cs.reduce((s, k) => s + k.monto_de_pago + k.monto_de_saldo, 0)).toBe(b.r - retenido);
    expect(b, JSON.stringify(b)).toMatchObject({ bp: retenido, ok: true });
  }, 240_000);

  it("T15·1 · revocación total con el envío aparte ya prestado: otra ronda incompleta del saldo solo ofrece lo nuevo", async () => {
    // Camino de cancelar-mi-compra (A.1.1): la clienta pide el envío aparte, lo paga, sale lo de
    // existencia y lo devuelve; luego llega la preventa y su saldo queda incompleto.
    const { p, cargo } = await mixtoConCargo();
    await pagar(jefa, cargo);
    datos(await jefa.sb.rpc("enviar_lo_de_existencia", { p_pedido_id: p.id, p_paqueteria: "estafeta", p_guia: "GUIA-T15" }));
    await sql("update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'revocacion' where id = $1", [
      p.itemIds[0],
    ]);
    await sql(
      `select public._crear_compensacion($1, 'revocacion', array['reembolso','credito'], 300, 0, null,
                                         array[$2]::uuid[], 'esperando_eleccion', 'Devolución de lo de existencia')`,
      [p.id, p.itemIds[0]],
    );
    datos(await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null }));
    const saldo = (await pagoSaldo(p.id))!.id as string;
    const montoSaldo = await montoDe(saldo);
    await rechazar(saldo, "monto_incompleto", 100);
    await conComprobante(saldo);

    expect((await cancelaLaClienta(p, null)).ok).toBe(true);
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");
    const extra = await montoDe(cargo);
    const b0 = await bolsaCuadra(p.id);
    // El envío aparte que sí se prestó no se devuelve (A.1.1); lo demás, con lo que llegó del saldo, sí.
    expect(b0, JSON.stringify(b0)).toMatchObject({ bp: extra, ok: true });

    // Ya cancelado, la ronda abierta se rechaza: llegaron $50 más (faltan 50 en vez de 100).
    datos(await rechazarAbierta(saldo, 50));
    const inc = vivas(await compensacionesDe(p.id)).filter((k) => k.causa === "pago_incompleto");
    expect(inc.map((k) => [k.pago_id, k.monto_de_pago])).toEqual([[saldo, 50]]);
    const b = await bolsaCuadra(p.id);
    expect(b.r).toBe(b0.r + 50);
    expect(vivas(await compensacionesDe(p.id)).reduce((s, k) => s + k.monto_de_pago, 0)).toBe(b.r - extra);
    expect(b, JSON.stringify(b)).toMatchObject({ bp: extra, ok: true });
    // Sin el tope, se ofrecía todo lo que llegó del saldo (ya incluido en la revocación) hasta Bp.
    expect(montoSaldo - 50).toBeGreaterThan(extra);
  }, 240_000);

  it("T15 · I7: ningún pedido de esta corrida devuelve de más ni deja la bolsa negativa", async () => {
    expect(await i7Rotos()).toEqual([]);
  });
});
